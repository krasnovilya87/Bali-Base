// Map points of event venues that are not in venues.ts: Google Places text search, one request per place.
// Answers (also "not found") are kept in telegram_places/{key} and asked again after CACHE_DAYS.
import { createHash } from 'node:crypto';
import { adminDb } from '../firebaseAdmin';
import { canSpendGooglePlacesRequest, logSuccessfulGooglePlacesRequest } from '../googlePlacesReviews/firestoreStore';
import type { Listing, LogFn, StopCheck } from './extract';
import { getSiteSchema } from './schema';
import { districtOfPoint, type GeoPoint } from './venues';

const PLACES = adminDb.collection('telegram_places');
const CACHE_DAYS = 30; // Google allows keeping coordinates for up to 30 days
const FIELD_MASK = 'places.id,places.displayName,places.location';
const REQUEST_TIMEOUT_MS = 15_000;
// Bali with the Nusa and Gili islands.
const BOUNDS = { low: { latitude: -8.95, longitude: 114.4 }, high: { latitude: -8.05, longitude: 116.12 } };

type FoundPlace = { name: string; point: GeoPoint };
type GooglePlace = { id?: string; displayName?: { text?: string }; location?: { latitude: number; longitude: number } };

const CYRILLIC: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n',
  о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '',
  э: 'e', ю: 'iu', я: 'ia'
};
// One spelling for Latin and Cyrillic names: "Савая" and "Savaya" both give "savaia".
const fold = (text: string) => text.toLowerCase().normalize('NFKD').replace(/и\u0306/g, 'й').replace(/\p{M}|['’`]/gu, '')
  .replace(/[а-яё]/g, letter => CYRILLIC[letter] ?? letter)
  .replace(/ph/g, 'f').replace(/c(?!h)/g, 'k').replace(/w/g, 'v').replace(/y/g, 'i').replace(/(.)\1+/g, '$1');

// Words that do not name a particular place.
const GENERIC = new Set(['the', 'a', 'at', 'in', 'of', 'and', 'by', 'bali', 'бали', 'indonesia', 'beach', 'бич', 'пляж', 'club', 'клуб',
  'cafe', 'кафе', 'restaurant', 'ресторан', 'bar', 'бар', 'studio', 'студия', 'villa', 'вилла', 'private', 'hotel', 'отель', 'resort',
  'space', 'center', 'centre', 'центр', 'house', 'yoga', 'йога', 'online', 'онлайн', 'zoom', 'tba', 'secret', 'location', 'в', 'на']
  .map(fold));
const words = (text: string) => {
  const districts = new Set(getSiteSchema().districts.flatMap(district => district.split('_')).map(fold));
  return (text.match(/[\p{L}\p{N}'’`]+/gu) || []).map(fold).filter(word => word && !GENERIC.has(word) && !districts.has(word));
};

// Google always answers with something similar, so every meaningful word of the shorter name must be in the other.
const isSameName = (wanted: string, found: string) => {
  const [short, long] = [words(wanted), words(found)].sort((a, b) => a.length - b.length);
  return short.join('').length >= 3 && short.every(word => long.includes(word));
};

const searchGoogle = async (venue: string, district: string, apiKey: string): Promise<FoundPlace | null> => {
  const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': FIELD_MASK },
    body: JSON.stringify({
      textQuery: [venue, district.replace(/_/g, ' '), 'Bali'].filter(Boolean).join(', '),
      languageCode: 'en',
      pageSize: 5,
      locationRestriction: { rectangle: BOUNDS }
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(`Google Places ${response.status}: ${body?.error?.message || 'request failed'}`);
  }
  const { places = [] } = await response.json() as { places?: GooglePlace[] };
  const match = places.find(place => place.location && isSameName(venue, place.displayName?.text || ''));
  await logSuccessfulGooglePlacesRequest({
    listingId: 'telegram-import', placeId: match?.id || '', purpose: 'background', fieldMask: FIELD_MASK
  });
  return match ? {
    name: match.displayName?.text || venue,
    point: { lat: match.location!.latitude, lng: match.location!.longitude }
  } : null;
};

/** Puts events on their venue. A venue that cannot be found leaves the event at the centre of its district. */
export const locateEventVenues = async (listings: Listing[], log: LogFn, checkStop: StopCheck) => {
  const pending = listings.filter(listing => listing.venueQuery && words(listing.venueQuery).length);
  if (!pending.length) return;
  const apiKey = process.env.GOOGLE_PLACES_API_KEY || process.env.GOOGLE_MAPS_PLATFORM_KEY;
  const found = new Map<string, FoundPlace | null>();
  let googleOff = apiKey ? '' : 'GOOGLE_PLACES_API_KEY is not set';
  let located = 0;
  for (const listing of pending) {
    await checkStop();
    const venue = String(listing.venueQuery).trim().slice(0, 120);
    const key = createHash('sha1').update(`${fold(venue)}|${listing.district || ''}`).digest('hex');
    try {
      if (!found.has(key)) {
        const cached = (await PLACES.doc(key).get()).data();
        if (cached && Date.now() - Date.parse(cached.checkedAt) < CACHE_DAYS * 86_400_000) {
          found.set(key, cached.place || null);
        } else {
          if (googleOff) continue;
          const quota = await canSpendGooglePlacesRequest('background');
          if (!quota.allowed) {
            googleOff = quota.reason;
            continue;
          }
          const place = await searchGoogle(venue, listing.district || '', apiKey!);
          found.set(key, place);
          await PLACES.doc(key).set({ venue, district: listing.district || '', place, checkedAt: new Date().toISOString() });
        }
      }
    } catch (error: any) {
      // A refused key or a network failure would repeat for every venue: the rest waits for the next run.
      googleOff = error.message;
    }
    const place = found.get(key);
    if (!place) continue;
    listing.locationCoords = place.point;
    listing.district = districtOfPoint(place.point, listing.district);
    located += 1;
  }
  log(`event venues: ${located} of ${pending.length} found on the map${googleOff ? `; Google search is off: ${googleOff}` : ''}`);
};
