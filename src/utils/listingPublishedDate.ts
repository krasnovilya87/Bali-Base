import type { Listing } from '../types';

type DatedListing = Pick<Listing, 'createdAt' | 'importSource' | 'sourceUrl' | 'importedAt' | 'sourcePublishedAt'>;

// A site page imported before sourcePublishedAt existed got the time of the scan as createdAt
// when the page had no date. Such a createdAt sits right next to importedAt.
const SCAN_TIME_GAP_MS = 6 * 60 * 60 * 1000;

const validDate = (value?: string) => (value && Number.isFinite(Date.parse(value)) ? value : undefined);

/**
 * When the listing was first published: at its source (Telegram post, other site) for imported listings,
 * on Bali Base for listings created here. Undefined when the source never gave a date.
 */
export const listingPublishedDate = (listing: DatedListing): string | undefined => {
  const stored = validDate(listing.sourcePublishedAt);
  if (stored) return stored;

  const createdAt = validDate(listing.createdAt);
  const isImported = listing.importSource === 'telegram' || listing.importSource === 'site'
    || Boolean(listing.importedAt) || Boolean(listing.sourceUrl);
  if (!isImported) return createdAt;

  // Telegram imports always took createdAt from the post itself.
  const isTelegram = listing.importSource === 'telegram' || /^https:\/\/t\.me\//i.test(listing.sourceUrl || '');
  if (isTelegram) return createdAt;

  // Older site imports: trust createdAt only when it is clearly older than the import itself.
  const importedAt = validDate(listing.importedAt);
  if (createdAt && importedAt && Date.parse(importedAt) - Date.parse(createdAt) > SCAN_TIME_GAP_MS) return createdAt;
  return undefined;
};
