// A compact copy of the imported listings already on the site, so every parser run can check a new listing
// against all of them before writing it, at the cost of a few reads instead of one read per listing.
//   telegram_import/dedupe            { builtAt, shards: { <section>: number of parts } }
//   telegram_import/dedupe_<section>_<n>  { entries: DedupeEntry[] }  (parts, a document holds at most 1 MiB)
// The first run (or a run a week after the last full build) reads the four listing collections once and
// rebuilds the copy; after that each run adds the listings it creates.
import { adminDb } from '../firebaseAdmin';
import { SECTIONS, type Listing } from './extract';
import { comparedTitle, groupDuplicates, isDuplicateListing } from './duplicates';

const IMPORT = adminDb.collection('telegram_import');
const COLLECTIONS = ['housing_for_rent_listing', 'transport_for_rent', 'services', 'market'];
const HIDDEN = new Set(['rejected', 'declined', 'banned']);
// Entries per part (well under 1 MiB with Cyrillic texts) and the newest entries kept per section.
const PART_SIZE = 300;
const MAX_ENTRIES = 3000;
const REBUILD_MS = 7 * 86_400_000;

export type DedupeEntry = Listing & { id: string; collection: string };

const short = (value: unknown, length: number) => (typeof value === 'string' ? value.slice(0, length) : undefined);

// Only the fields the duplicate rule reads.
export const toEntry = (collection: string, id: string, listing: Listing): DedupeEntry => JSON.parse(JSON.stringify({
  id,
  collection,
  category: listing.category,
  subCategory: listing.subCategory,
  serviceSubcategory: listing.serviceSubcategory,
  title: short(comparedTitle(listing), 150),
  description: short(listing.description, 500), // the rule compares the first 500 characters
  contacts: {
    authorId: listing.contacts?.authorId || null,
    authorUsername: listing.contacts?.authorUsername || null,
    phones: listing.contacts?.phones || [],
    usernames: listing.contacts?.usernames || []
  },
  telegramUsername: listing.telegramUsername,
  whatsappNumber: listing.whatsappNumber,
  pricePerDay: listing.pricePerDay,
  pricePerMonth: listing.pricePerMonth,
  district: listing.district,
  vehicleModel: listing.vehicleModel,
  classifiedAttributes: {
    classified_model: listing.classifiedAttributes?.classified_model,
    afisha_event_date: listing.classifiedAttributes?.afisha_event_date
  },
  importSource: listing.importSource,
  sourceChannel: listing.sourceChannel,
  sourceUrl: listing.sourceUrl,
  status: listing.status,
  createdAt: listing.createdAt,
  sourcePublishedAt: listing.sourcePublishedAt
}));

const listingDate = (entry: DedupeEntry) => String(entry.sourcePublishedAt || entry.createdAt || '');

export const loadDedupeIndex = async (log: (line: string) => void) => {
  const meta = await IMPORT.doc('dedupe').get();
  const shards = (meta.get('shards') || {}) as Record<string, number>;
  const bySection: Record<string, DedupeEntry[]> = Object.fromEntries(SECTIONS.map(section => [section, []]));
  if (Date.now() - (Date.parse(meta.get('builtAt') || '') || 0) < REBUILD_MS) {
    for (const section of SECTIONS) {
      const parts = await Promise.all(Array.from({ length: shards[section] || 0 }, (_, index) => IMPORT.doc(`dedupe_${section}_${index}`).get()));
      bySection[section] = parts.flatMap(part => (part.get('entries') || []) as DedupeEntry[]);
    }
    return { bySection, rebuilt: false };
  }
  for (const collection of COLLECTIONS) {
    const docs = await adminDb.collection(collection).where('importSource', 'in', ['telegram', 'site']).get();
    for (const doc of docs.docs) {
      const data = doc.data();
      if (HIDDEN.has(data.status) || !bySection[data.category]) continue;
      bySection[data.category].push(toEntry(collection, doc.id, data));
    }
  }
  log(`duplicate index rebuilt from the site: ${Object.values(bySection).reduce((sum, list) => sum + list.length, 0)} listings`);
  return { bySection, rebuilt: true };
};

export const saveDedupeIndex = async (bySection: Record<string, DedupeEntry[]>, sections: Iterable<string>, rebuilt: boolean) => {
  const shards: Record<string, number> = {};
  for (const section of sections) {
    const entries = [...(bySection[section] || [])].sort((a, b) => listingDate(b).localeCompare(listingDate(a))).slice(0, MAX_ENTRIES);
    bySection[section] = entries;
    shards[section] = Math.ceil(entries.length / PART_SIZE);
    for (let index = 0; index < shards[section]; index += 1) {
      await IMPORT.doc(`dedupe_${section}_${index}`).set({ entries: entries.slice(index * PART_SIZE, (index + 1) * PART_SIZE) });
    }
  }
  await IMPORT.doc('dedupe').set({ shards, ...(rebuilt ? { builtAt: new Date().toISOString() } : {}) }, { merge: true });
};

// The listing already on the site that a new listing repeats, if any.
export const findExistingDuplicate = (bySection: Record<string, DedupeEntry[]>, listing: Listing) =>
  (bySection[listing.category] || []).find(entry => entry.id !== listing.id && isDuplicateListing(entry, listing)) || null;

const exists = async (entry: DedupeEntry) => {
  const snapshot = await adminDb.collection(entry.collection).doc(entry.id).get();
  return snapshot.exists && !HIDDEN.has(snapshot.get('status'));
};

// A listing that was deleted or rejected on the site since the index was built is dropped from it.
export const confirmEntry = async (bySection: Record<string, DedupeEntry[]>, entry: DedupeEntry) => {
  if (await exists(entry)) return true;
  bySection[entry.category] = (bySection[entry.category] || []).filter(item => item.id !== entry.id);
  return false;
};

/**
 * End of a run: duplicates among the listings already on the site are hidden (status "rejected",
 * duplicateOf = the copy that stays), not deleted, so a copy can be restored. The copy that stays
 * is checked on the site first.
 */
export const hideExistingDuplicates = async (
  bySection: Record<string, DedupeEntry[]>,
  dryRun: boolean,
  log: (line: string) => void
) => {
  let hidden = 0;
  const changed = new Set<string>();
  for (const section of SECTIONS) {
    for (const { keeper, copies } of groupDuplicates(bySection[section] || [])) {
      if (!(await confirmEntry(bySection, keeper as DedupeEntry))) {
        changed.add(section);
        continue; // the next run groups them again without it
      }
      for (const copy of copies as DedupeEntry[]) {
        if (dryRun) {
          log(`[dry run] would hide duplicate ${copy.id} (keep ${keeper.id})`);
          continue;
        }
        try {
          await adminDb.collection(copy.collection).doc(copy.id).set({
            status: 'rejected',
            isApproved: false,
            rejectionReason: 'Дублирующееся объявление.',
            rejectionComment: `Дубликат ${keeper.id}`,
            duplicateOf: keeper.id,
            hiddenAsDuplicateAt: new Date().toISOString()
          }, { merge: true });
          bySection[section] = bySection[section].filter(item => item.id !== copy.id);
          changed.add(section);
          hidden += 1;
          log(`- duplicate hidden: ${copy.id} (kept ${keeper.id})`);
        } catch (error: any) {
          log(`hiding duplicate ${copy.id} failed: ${error.message}`);
        }
      }
    }
  }
  return { hidden, changed };
};
