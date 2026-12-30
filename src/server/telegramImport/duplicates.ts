// Reposts and duplicates among imported listings: the same post published again, or one person
// advertising the same thing again (a shared contact plus a similar text in the same subcategory).
// No imports beyond types, so scripts can use it without the parser's services.
import type { Contacts, Listing } from './extract';

// Letters of any alphabet and digits; \W alone would drop Cyrillic and every other non-Latin letter.
export const norm = (text: string) => String(text || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);

// Ratcliff/Obershelp similarity, the same measure as Python's difflib.SequenceMatcher.ratio().
export const similarity = (a: string, b: string) => {
  if (!a.length && !b.length) return 1;
  const matches = (left: string, right: string): number => {
    if (!left.length || !right.length) return 0;
    let best = 0;
    let bestLeft = 0;
    let bestRight = 0;
    const lengths = new Array(right.length + 1).fill(0);
    for (let i = 1; i <= left.length; i += 1) {
      let previous = 0;
      for (let j = 1; j <= right.length; j += 1) {
        const current = lengths[j];
        lengths[j] = left[i - 1] === right[j - 1] ? previous + 1 : 0;
        if (lengths[j] > best) {
          best = lengths[j];
          bestLeft = i - best;
          bestRight = j - best;
        }
        previous = current;
      }
    }
    if (!best) return 0;
    return best
      + matches(left.slice(0, bestLeft), right.slice(0, bestRight))
      + matches(left.slice(bestLeft + best), right.slice(bestRight + best));
  };
  return (2 * matches(a, b)) / (a.length + b.length);
};

// The title as the post had it: the title on the card is unified (titles.ts), so different offers may share it.
export const comparedTitle = (listing: Listing) => String(listing.sourceTitle || listing.title || '');

// The same event posted again (often by different people): same date and a near-identical title.
const sameEvent = (a: Listing, b: Listing) => {
  const dateA = a.classifiedAttributes?.afisha_event_date;
  if (!dateA || dateA !== b.classifiedAttributes?.afisha_event_date) return false;
  const titleA = norm(comparedTitle(a));
  const titleB = norm(comparedTitle(b));
  if (!titleA || !titleB) return false;
  return titleA === titleB || similarity(titleA, titleB) >= 0.8;
};

// Words that carry meaning: 3+ letters, or any number (prices, sizes, bedrooms).
const keywords = (text: string) => new Set(norm(text).split(' ').filter(word => word.length >= 3 || /\d/.test(word)));

// Share of the shorter text's keywords that the other text also has (0..1); word order does not matter,
// so a reworded or shortened repost still scores high.
export const keywordOverlap = (a: string, b: string) => {
  const left = keywords(a);
  const right = keywords(b);
  if (!left.size || !right.size) return 0;
  let common = 0;
  left.forEach(word => { if (right.has(word)) common += 1; });
  return common / Math.min(left.size, right.size);
};

// Every contact of a listing as "kind:value": the post author, phones, @usernames.
export const contactKeys = (listing: Listing) => {
  const contacts = (listing.contacts || {}) as Partial<Contacts>;
  const keys = new Set<string>();
  if (contacts.authorId) keys.add(`author:${contacts.authorId}`);
  (contacts.phones || []).forEach(phone => keys.add(`phone:${String(phone).replace(/\D/g, '')}`));
  [contacts.authorUsername, ...(contacts.usernames || []), listing.telegramUsername]
    .filter(Boolean).forEach(name => keys.add(`user:${String(name).toLowerCase()}`));
  if (listing.whatsappNumber) keys.add(`phone:${String(listing.whatsappNumber).replace(/\D/g, '')}`);
  keys.delete('phone:');
  return keys;
};

const shareContact = (a: Listing, b: Listing) => {
  const keysA = contactKeys(a);
  for (const key of contactKeys(b)) if (keysA.has(key)) return true;
  return false;
};

// Same section and the same subcategory (for services also the same service type).
const sameTopic = (a: Listing, b: Listing) => a.category === b.category
  && (a.subCategory || '') === (b.subCategory || '')
  && (a.category !== 'services' || (a.serviceSubcategory || '') === (b.serviceSubcategory || ''));

const OBJECT_SECTIONS = new Set(['housing', 'transport', 'investments']);
const TITLE_OVERLAP = 0.5;
// Runs of digits in a title: "2BR" and "2 спальни" both give 2, "ZX25R" gives 25.
const titleNumbers = (listing: Listing) => new Set(norm(comparedTitle(listing)).match(/\d+/g) || []);

// Signs of two different offers from one seller (an agency posting different villas from one template):
// prices more than 10% apart, another district, another model.
const differentOffer = (a: Listing, b: Listing) => {
  const priceA = Number(a.pricePerMonth || a.pricePerDay) || 0;
  const priceB = Number(b.pricePerMonth || b.pricePerDay) || 0;
  if (priceA > 0 && priceB > 0 && Math.abs(priceA - priceB) / Math.max(priceA, priceB) > 0.1) return true;
  if (a.district && b.district && a.district !== b.district) return true;
  const modelA = norm(a.classifiedAttributes?.classified_model || a.vehicleModel || '');
  const modelB = norm(b.classifiedAttributes?.classified_model || b.vehicleModel || '');
  if (modelA && modelB && modelA !== modelB) return true;
  // Numbers in the titles that have nothing in common: "3BR" and "2BR", "Ninja 250" and "ZX25R".
  const numbersA = titleNumbers(a);
  const numbersB = titleNumbers(b);
  if (numbersA.size && numbersB.size && ![...numbersA].some(token => numbersB.has(token))) return true;
  // Pages of one site are its different objects (a site gives every page the same phone).
  if (a.importSource === 'site' && b.importSource === 'site' && a.sourceChannel === b.sourceChannel
    && a.sourceUrl && b.sourceUrl && a.sourceUrl !== b.sourceUrl) return true;
  // Rental and property agencies post many objects with one contact and one template text:
  // there the titles have to name the same object too.
  if (OBJECT_SECTIONS.has(a.category) && keywordOverlap(comparedTitle(a), comparedTitle(b)) < TITLE_OVERLAP) return true;
  return false;
};

const REPOST_TEXT_SIMILARITY = 0.85;
const DUPLICATE_TEXT_SIMILARITY = 0.65;
const DUPLICATE_KEYWORD_OVERLAP = 0.6;

/** True when listing b repeats listing a (a repost, or the same offer posted again by the same person). */
export const isDuplicateListing = (a: Listing, b: Listing) => {
  if (a.category !== b.category) return false;
  if (a.category === 'afisha' && sameEvent(a, b)) return true;
  const textA = norm(a.description);
  const textB = norm(b.description);
  if (textA && textA === textB) return true;
  const author = b.contacts?.authorId;
  // one author advertising the same service again with a reworded text
  if (a.category === 'services' && author && a.contacts?.authorId === author
    && a.serviceSubcategory === b.serviceSubcategory) return true;
  if (!shareContact(a, b) || differentOffer(a, b)) return false;
  const textSimilarity = similarity(textA, textB);
  // a repost of a near-identical text, even if the AI gave it another subcategory
  if (textSimilarity >= REPOST_TEXT_SIMILARITY) return true;
  if (!sameTopic(a, b)) return false;
  return textSimilarity >= DUPLICATE_TEXT_SIMILARITY
    || keywordOverlap(`${comparedTitle(a)} ${a.description}`, `${comparedTitle(b)} ${b.description}`) >= DUPLICATE_KEYWORD_OVERLAP;
};

export const mergeReposts = (listings: Listing[]) => {
  const kept: Listing[] = [];
  for (const listing of [...listings].sort((a, b) => b.createdAt.localeCompare(a.createdAt))) { // keep the newest
    const twin = kept.find(other => isDuplicateListing(other, listing));
    if (twin) {
      twin.repostUrls = [...(twin.repostUrls || []), listing.sourceUrl];
      if (!twin.photoIds.length && !twin.photoUrls?.length && (listing.photoIds.length || listing.photoUrls?.length)) {
        twin.photoIds = listing.photoIds;
        twin.photoChannel = listing.photoChannel;
        twin.photoUrls = listing.photoUrls;
      }
    } else {
      kept.push(listing);
    }
  }
  return kept;
};

const isActive = (listing: Listing) => listing.status === 'active';
const listingDate = (listing: Listing) => String(listing.sourcePublishedAt || listing.createdAt || '');

/**
 * Listings already on the site, grouped by duplicates. The copy that stays: an active (published) one first,
 * then the newest by its publication date at the source.
 */
export const groupDuplicates = (listings: Listing[]) => {
  const ordered = [...listings].sort((a, b) => Number(isActive(b)) - Number(isActive(a))
    || listingDate(b).localeCompare(listingDate(a)));
  const groups: Array<{ keeper: Listing; copies: Listing[] }> = [];
  for (const listing of ordered) {
    const group = groups.find(item => isDuplicateListing(item.keeper, listing));
    if (group) group.copies.push(listing);
    else groups.push({ keeper: listing, copies: [] });
  }
  return groups.filter(group => group.copies.length);
};
