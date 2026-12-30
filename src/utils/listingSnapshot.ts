// Active listings from listing_snapshot (published by src/server/telegramImport/listingSnapshot.ts): a visitor
// reads a few packed documents instead of every listing.
import { doc, getDocFromCache, getDocFromServer, type Bytes, type Firestore } from 'firebase/firestore';

const VISITOR_MAX_AGE_MS = 3 * 86_400_000;
// Admins edit what they load, so they get the snapshot only while the computer keeps it up to date.
const ADMIN_MAX_AGE_MS = 12 * 60_000;
const WRITES_KEY = 'bali_base_recent_listing_writes';
const WRITE_MARGIN_MS = 5 * 60_000;
const WRITES_LIMIT = 200;

export type ListingSnapshot = { builtAt: number; collections: Record<string, any[]> };
type ListingWrite = { path: string; id: string; at: number };

const unpack = async (parts: Uint8Array[]) => {
  const stream = new Blob(parts as BlobPart[]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
};

/** The snapshot, or null when the listings have to be read from their collections. */
export const loadListingSnapshot = async (db: Firestore, forAdmin: boolean): Promise<ListingSnapshot | null> => {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const metaRef = doc(db, 'listing_snapshot', 'meta');
    let offline = false;
    const meta = await getDocFromServer(metaRef).catch(error => {
      if (forAdmin) throw error;
      // No connection or no quota left: the last snapshot kept by this browser is better than nothing.
      offline = true;
      return getDocFromCache(metaRef);
    });
    if (!meta.exists()) return null;
    const { version, parts, builtAt, checkedAt } = meta.data() as { version: string; parts: number; builtAt: string; checkedAt: string };
    if (!offline && Date.now() - Date.parse(checkedAt) > (forAdmin ? ADMIN_MAX_AGE_MS : VISITOR_MAX_AGE_MS)) return null;
    // A part never changes, so one kept by the browser is not read again.
    const data = await Promise.all(Array.from({ length: parts }, async (_, index) => {
      const partRef = doc(db, 'listing_snapshot', `${version}-${index}`);
      const part = await getDocFromCache(partRef).then(cached => (cached.exists() ? cached : getDocFromServer(partRef)))
        .catch(() => getDocFromServer(partRef));
      if (!part.exists()) throw new Error(`part ${index} of the listing snapshot is missing`);
      return (part.get('data') as Bytes).toUint8Array();
    }));
    return { builtAt: Date.parse(builtAt), collections: await unpack(data) };
  } catch (error) {
    console.warn('Listing snapshot is not available, reading the collections', error);
    return null;
  }
};

const readWrites = (): ListingWrite[] => {
  try {
    const writes = JSON.parse(localStorage.getItem(WRITES_KEY) || '[]');
    return Array.isArray(writes) ? writes : [];
  } catch {
    return [];
  }
};

/** Remembers a listing changed in this browser: the snapshot shows the change only a few minutes later. */
export const rememberListingWrite = (path: string, id: string) => {
  try {
    const others = readWrites().filter(write => write.path !== path || write.id !== id);
    localStorage.setItem(WRITES_KEY, JSON.stringify([...others, { path, id, at: Date.now() }].slice(-WRITES_LIMIT)));
  } catch {
    // Private mode or a full storage: the change appears with the next snapshot.
  }
};

/** Listings of a collection changed in this browser that the snapshot may not have yet. */
export const listingWritesAfter = (path: string, builtAt: number) =>
  readWrites().filter(write => write.path === path && write.at > builtAt - WRITE_MARGIN_MS).map(write => write.id);
