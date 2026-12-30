// Active listings of the site packed into a few documents, so a visitor reads about 5 documents instead of
// thousands (the free Firestore plan allows 50,000 reads a day). Published by the watcher on the owner's computer:
//   listing_snapshot/meta              { version, parts, hash, builtAt, checkedAt, previous }
//   listing_snapshot/{version}-{n}     { data }  gzip of JSON { <collection>: [{ id, ...listing }] }, cut into parts
// The listeners read every active listing once at start, then only the changed ones. The site reads the
// snapshot in src/utils/listingSnapshot.ts and falls back to the collections when it is missing or too old.
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { adminDb } from '../firebaseAdmin';

const SNAPSHOT = adminDb.collection('listing_snapshot');
const META = SNAPSHOT.doc('meta');
const COLLECTIONS = ['housing_for_rent_listing', 'transport_for_rent', 'services', 'market'];
const PART_BYTES = 900_000; // a document holds at most 1 MiB
const QUIET_MS = 20_000; // changes usually come in groups: wait until they stop
const MIN_INTERVAL_MS = 2 * 60_000;
const CHECKED_MS = 5 * 60_000;
const RETRY_MIN_MS = 60_000;
const RETRY_MAX_MS = 30 * 60_000;
const HEALTHY_MS = 60 * 60_000;

type Version = { version: string; parts: number };
type Meta = Version & { hash: string; builtAt: string; checkedAt: string; previous?: Version | null };

// Firestore dates become ISO strings, as most dates of a listing already are.
const plain = (value: any): any => {
  if (value === null || typeof value !== 'object') return value;
  if (typeof value.toDate === 'function') return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(plain);
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, plain(item)]));
};

export const startListingSnapshot = (log: (line: string) => void) => {
  const listings = new Map<string, Map<string, unknown>>(); // a collection appears after its first answer
  const live = new Set<string>();
  let publishedAt = 0;
  let changedAt = 0;
  let dirty = false;
  let busy = false;
  let retryAt = 0;

  const ready = () => COLLECTIONS.every(name => live.has(name));

  const publish = async () => {
    dirty = false;
    // builtAt is the moment of the data: a change that comes during the upload belongs to the next version.
    const now = new Date().toISOString();
    const json = JSON.stringify(Object.fromEntries(COLLECTIONS.map(name => [
      name,
      [...listings.get(name)!].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, listing]) => listing)
    ])));
    const hash = createHash('sha1').update(json).digest('hex');
    const current = (await META.get()).data() as Meta | undefined;
    if (current?.hash === hash) {
      await META.update({ builtAt: now, checkedAt: now });
      return;
    }
    const packed = gzipSync(json);
    const version = Date.now().toString(36);
    const parts = Math.ceil(packed.length / PART_BYTES);
    const batch = adminDb.batch();
    for (let index = 0; index < parts; index += 1) {
      batch.set(SNAPSHOT.doc(`${version}-${index}`), { data: packed.subarray(index * PART_BYTES, (index + 1) * PART_BYTES) });
    }
    // The previous version stays for visitors who are loading it now; the one before it is removed.
    const old = current?.previous;
    for (let index = 0; index < (old?.parts || 0); index += 1) batch.delete(SNAPSHOT.doc(`${old!.version}-${index}`));
    const meta: Meta = {
      version, parts, hash, builtAt: now, checkedAt: now,
      previous: current ? { version: current.version, parts: current.parts } : null
    };
    batch.set(META, meta);
    await batch.commit();
    const count = [...listings.values()].reduce((sum, items) => sum + items.size, 0);
    log(`listing snapshot published: ${count} listings, ${Math.round(packed.length / 1024)} KB, ${parts} parts`);
  };

  const listen = (name: string, retryMs = RETRY_MIN_MS) => {
    const startedAt = Date.now();
    adminDb.collection(name).where('status', '==', 'active').onSnapshot(snapshot => {
      const items = live.has(name) ? listings.get(name)! : new Map<string, unknown>();
      snapshot.docChanges().forEach(({ type, doc }) => {
        if (type === 'removed') items.delete(doc.id);
        else items.set(doc.id, { ...plain(doc.data()), id: doc.id });
      });
      listings.set(name, items);
      live.add(name);
      dirty = true;
      changedAt = Date.now();
    }, error => {
      live.delete(name);
      // Every new listener reads the whole collection, so repeated failures wait longer and longer.
      const wait = Date.now() - startedAt > HEALTHY_MS ? RETRY_MIN_MS : retryMs;
      log(`listing snapshot: ${name}: ${error.message}, listening again in ${Math.round(wait / 60_000)} min`);
      setTimeout(() => listen(name, Math.min(wait * 2, RETRY_MAX_MS)), wait);
    });
  };
  COLLECTIONS.forEach(name => listen(name));

  setInterval(() => {
    const now = Date.now();
    if (busy || !ready() || now < retryAt) return;
    const canPublish = dirty && now - publishedAt >= MIN_INTERVAL_MS
      && (now - changedAt >= QUIET_MS || now - publishedAt >= 2 * MIN_INTERVAL_MS);
    // Tells the site that the snapshot is alive although nothing has changed.
    if (!canPublish && (dirty || now - publishedAt < CHECKED_MS)) return;
    busy = true;
    const checked = new Date(now).toISOString();
    void (canPublish ? publish() : META.update({ builtAt: checked, checkedAt: checked }))
      .then(() => { publishedAt = now; })
      .catch(error => {
        dirty = true;
        retryAt = Date.now() + CHECKED_MS;
        log(`listing snapshot not published: ${error instanceof Error ? error.message : error}`);
      })
      .finally(() => { busy = false; });
  }, 10_000);
};
