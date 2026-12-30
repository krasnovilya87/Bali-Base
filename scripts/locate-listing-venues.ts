// Imported listings that name a well-known place (Savaya, Nuanu, FINNS...) but stand at the centre of their
// district, saved before the parser knew the places (src/server/telegramImport/venues.ts).
// Prints them; with --apply moves them to the place. A listing whose point was set by hand is left alone.
// --google also looks up the venues of upcoming events that are not in venues.ts (spends Google Places requests).
// Before writing, the old values are saved to logs/locate-listing-venues-<time>.json.
//   npx tsx scripts/locate-listing-venues.ts [--google] [--apply]
import '../src/server/env';
import { mkdirSync, writeFileSync } from 'node:fs';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../src/server/firebaseAdmin';
import { getSiteSchema } from '../src/server/telegramImport/schema';
import { locateEventVenues } from '../src/server/telegramImport/venueLookup';
import { districtOfPoint, findListingVenue, type GeoPoint } from '../src/server/telegramImport/venues';

const COLLECTIONS = ['market', 'services', 'housing_for_rent_listing', 'transport_for_rent'];
const HIDDEN = new Set(['rejected', 'declined', 'banned']);
const NEARBY_FIELDS = ['nearbySpots', 'nearbySpotsUpdatedAt', 'nearbySpotsStatus', 'nearbySpotsError'];
const BATCH_LIMIT = 400;
const apply = process.argv.includes('--apply');
const google = process.argv.includes('--google');

type Move = {
  ref: FirebaseFirestore.DocumentReference;
  old: Record<string, any>;
  place: string;
  point: GeoPoint;
  district: string;
};

const samePoint = (a: GeoPoint, b: GeoPoint) => Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;

const main = async () => {
  const centers = Object.values(getSiteSchema().districtCenters);
  // The parser put a listing at a district centre, or gave it no point when the post names no district.
  const isUnplaced = (point?: GeoPoint | null) => !point || centers.some(center => samePoint(center, point));
  const today = new Date().toISOString().slice(0, 10);
  const moves: Move[] = [];
  const lookups: Array<{ ref: FirebaseFirestore.DocumentReference; old: Record<string, any>; query: Record<string, any> }> = [];

  for (const collection of COLLECTIONS) {
    const snapshot = await adminDb.collection(collection).where('importSource', 'in', ['telegram', 'site']).get();
    for (const doc of snapshot.docs) {
      const old = doc.data() as Record<string, any>;
      if (HIDDEN.has(old.status) || !old.category || !isUnplaced(old.locationCoords)) continue;
      const attributes = old.classifiedAttributes || {};
      const venueName = old.category === 'afisha' ? attributes.afisha_venue_name : undefined;
      const venue = findListingVenue({
        section: old.category, venueName, address: old.address, title: old.title, text: old.description
      });
      if (venue) {
        moves.push({ ref: doc.ref, old, place: venue.name, point: venue.point, district: districtOfPoint(venue.point, old.district) });
      } else if (google && venueName && String(attributes.afisha_event_end_date || attributes.afisha_event_date || '') >= today) {
        lookups.push({ ref: doc.ref, old, query: { venueQuery: String(venueName), district: old.district || '' } });
      }
    }
  }

  if (lookups.length) {
    await locateEventVenues(lookups.map(item => item.query), line => console.log(line), async () => undefined);
    for (const { ref, old, query } of lookups) {
      if (query.locationCoords) {
        moves.push({ ref, old, place: query.venueQuery, point: query.locationCoords, district: query.district });
      }
    }
  }

  for (const { ref, old, place, district } of moves) {
    console.log(`${ref.path} [${old.status}] ${String(old.title || '').slice(0, 60)}  -> ${place}`
      + (district !== old.district ? ` (district ${old.district || 'none'} -> ${district})` : ''));
  }

  if (apply && moves.length) {
    mkdirSync('logs', { recursive: true });
    const backup = `logs/locate-listing-venues-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    writeFileSync(backup, JSON.stringify(moves.map(({ ref, old }) => ({
      path: ref.path,
      ...Object.fromEntries(['locationCoords', 'district', ...NEARBY_FIELDS].map(field => [field, old[field] ?? null])),
      afisha_venue_name: old.classifiedAttributes?.afisha_venue_name ?? null
    })), null, 2));
    console.log(`\nold values saved to ${backup}`);
    for (let start = 0; start < moves.length; start += BATCH_LIMIT) {
      const batch = adminDb.batch();
      for (const { ref, old, place, point, district } of moves.slice(start, start + BATCH_LIMIT)) {
        batch.update(ref, {
          locationCoords: point,
          district,
          ...(old.category === 'afisha' && !old.classifiedAttributes?.afisha_venue_name
            ? { 'classifiedAttributes.afisha_venue_name': place } : {}),
          // Nearby places were measured from the old point.
          ...(old.nearbySpots?.length ? Object.fromEntries(NEARBY_FIELDS.map(field => [field, FieldValue.delete()])) : {})
        });
      }
      await batch.commit();
    }
    // The duplicate index keeps districts: the next parser run rebuilds it from the site.
    await adminDb.collection('telegram_import').doc('dedupe').set({ builtAt: '' }, { merge: true });
  }
  console.log(`\nlistings to move: ${moves.length}${apply ? ', moved' : ' (dry run, add --apply to move them)'}`);
};

main().then(() => process.exit(0)).catch(error => {
  console.error(error);
  process.exit(1);
});
