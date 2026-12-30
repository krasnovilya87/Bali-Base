// Well-known places of Bali named in posts (clubs, beach clubs, event spaces) and their map points.
// Points are from OpenStreetMap. A place that is not listed here is looked up by venueLookup.ts (events only).
import { getSiteSchema } from './schema';

export type GeoPoint = { lat: number; lng: number };
export type Venue = { name: string; point: GeoPoint };
type VenueEntry = Venue & {
  // Spellings that mean this place anywhere in a post (regular expression sources, lower case).
  names: string[];
  // Spellings that are also ordinary words: trusted only when they are the whole venue name given by the AI.
  shortNames?: string[];
};

const venue = (name: string, lat: number, lng: number, names: string[], shortNames?: string[]): VenueEntry =>
  ({ name, point: { lat, lng }, names, shortNames });

const VENUES: VenueEntry[] = [
  // A place inside Nuanu has its own name; those with their own point go before Nuanu itself.
  venue('Luna Beach Club', -8.62967, 115.09421, ['luna beach', 'луна бич'], ['luna', 'луна']),
  venue('Nuanu Creative City', -8.62722, 115.0991, ['nuanu', 'нуану']),
  venue('Savaya', -8.84641, 115.14065, ['savaya', 'сава[яеюй]']),
  venue('FINNS Beach Club', -8.66695, 115.13923, ["finn'?s(?! recreation| rec )", 'финн?с(?!к)']),
  venue('Atlas Beach Club', -8.66432, 115.13907, ['atlas (?:beach|super|bali)', 'атлас бич'], ['atlas', 'атлас']),
  venue('Potato Head Beach Club', -8.67892, 115.14987, ['potato head', 'пот[эе]йто х[эе]д']),
  venue('Klymax Discotheque', -8.67907, 115.14988, ['klymax', 'климакс диско'], ['климакс']),
  venue('La Brisa', -8.65458, 115.12481, ['la brisa', 'ла бриз']),
  venue('The Lawn', -8.6585, 115.12976, ['the lawn', 'lawn canggu'], ['lawn', 'лоун']),
  venue("Old Man's", -8.65905, 115.13086, ["old man'?s", 'олд м[эе]нс']),
  venue('Sand Bar', -8.65442, 115.12459, ['sand bar canggu'], ['sand bar', 'sandbar', 'сэнд бар', 'сандбар']),
  venue('Single Fin', -8.81501, 115.08892, ['single fin', 'сингл фин']),
  venue('Ulu Cliffhouse', -8.81407, 115.09152, ['ulu cliff[\\s-]*house', 'улу клифф?[\\s-]*хаус'], ['cliff[\\s-]*house', 'клифф?[\\s-]*хаус']),
  venue('The Istana', -8.81806, 115.08773, ['the istana', 'istana uluwatu'], ['istana', 'истана']),
  venue('El Kabron', -8.80194, 115.11741, ['el kabron', 'эль каброн']),
  venue('Sundays Beach Club', -8.84747, 115.15152, ['sundays beach'], ['sundays', 'сандейс']),
  venue('White Rock Beach Club', -8.84775, 115.15615, ['white rock beach'], ['white rock', 'вайт рок']),
  venue('Palmilla Beach Club', -8.84808, 115.15773, ['palmill?a', 'пальмил']),
  venue('Tropical Temptation Beach Club', -8.84823, 115.16091, ['tropical temptations?']),
  venue('GWK Cultural Park', -8.80915, 115.16519, ['gwk', 'garuda wisnu', 'гаруда вишну']),
  venue('Rock Bar', -8.78445, 115.13818, ['rock bar (?:bali|ayana)', 'ayana rock bar'], ['rock bar']),
  venue('Bali Nusa Dua Convention Center', -8.79607, 115.22591, ['nusa dua convention', 'bndcc']),
  venue('Mari Beach Club', -8.67334, 115.14621, ['mari beach', 'мари бич'], ['mari']),
  venue('Cafe del Mar', -8.69149, 115.164, ['caf[eé] del mar', 'кафе дель мар']),
  venue('KU DE TA', -8.68715, 115.15451, ['ku de ta', 'kudeta', 'ку де та']),
  venue('Mrs Sippy', -8.67965, 115.15105, ['mrs\\.? sippy', 'миссис сиппи']),
  venue('Mirror Lounge & Club', -8.67643, 115.15622, ['mirror (?:lounge|club|bali)'], ['mirror', 'миррор']),
  venue('La Favela', -8.68387, 115.16288, ['la favela', 'ла фавел']),
  venue('Motel Mexicola', -8.68216, 115.15384, ['mexicola', 'мексикол']),
  venue('Behind the Green Door', -8.66809, 115.14697, ['behind the green door']),
  venue('Samadi Bali', -8.64394, 115.13718, ['samadi bali'], ['samadi', 'самади']),
  venue('Tribal Bali', -8.64883, 115.125, ['tribal bali', 'tribal coworking'], ['tribal', 'трайбл']),
  venue('The Yoga Barn', -8.51958, 115.26581, ['yoga barn', 'йога барн']),
  venue('Pyramids of Chi', -8.47864, 115.26446, ['pyramids of chi', 'пирамид[ыа]? чи']),
  venue('PARQ Ubud', -8.48365, 115.26812, ['parq'], ['парк убуд']),
  venue('Titi Batu', -8.53653, 115.2668, ['titi batu', 'тити бату']),
  venue('Jungle Fish', -8.47884, 115.26076, ['jungle fish', 'джангл фиш']),
  venue('Cretya Ubud', -8.44011, 115.28059, ['cretya', 'крет[иь]я'])
];

// A name is not followed by more letters of a longer word; a Russian name may have a case ending ("в Финсе").
const nameRegExp = (names: string[]) => new RegExp(
  `(?<!\\p{L})(?:${names.map(name => (
    `(?:${name.replace(/ /g, '[\\s-]+')})${/[а-я]/.test(name) ? '\\p{Script=Cyrillic}{0,2}' : ''}`
  )).join('|')})(?!\\p{L})`,
  'gu'
);
const MATCHERS = VENUES.map(entry => ({
  entry,
  anywhere: nameRegExp(entry.names),
  whole: entry.shortNames && new RegExp(`^(?:${nameRegExp(entry.shortNames).source})$`, 'u')
}));

const normalize = (text: string) => text.toLowerCase().replace(/[’‘`]/g, "'");

// "5 minutes to Finns", "рядом с Нуану": the place is only a landmark, the listing is somewhere else.
const NEAR_BEFORE = /(?<!\p{L})(?:(?:near|nearby|close to|next to|opposite|walk|drive|min|mins|minutes?|km|dekat|menit|рядом|возле|около|недалеко|вблизи|близко|напротив|мин|минут\p{L}*|км|метр\p{L}*)(?!\p{L})[^.!?\n]{0,25}|(?:to|from|от|до)\s+(?:the\s+)?)$/u;
const NEAR_AFTER = /^[^.!?\n\d]{0,12}\d+\s*(?:min|km|m(?!\p{L})|мин|км|м(?!\p{L}))/u;
const isLandmark = (text: string, start: number, end: number) =>
  NEAR_BEFORE.test(text.slice(Math.max(0, start - 60), start)) || NEAR_AFTER.test(text.slice(end, end + 30));

/** The well-known place given as the venue name of an event. */
export const findVenueByName = (name: unknown): Venue | null => {
  if (typeof name !== 'string') return null;
  const text = normalize(name).trim();
  return MATCHERS.find(({ anywhere, whole }) => text.search(anywhere) >= 0 || whole?.test(text))?.entry || null;
};

/** The well-known place named first in a text, unless it is only a landmark near the listing. */
export const findVenueInText = (value: unknown): Venue | null => {
  if (typeof value !== 'string') return null;
  const text = normalize(value);
  let best: { entry: Venue; at: number } | null = null;
  for (const { entry, anywhere } of MATCHERS) {
    for (const match of text.matchAll(anywhere)) {
      if (isLandmark(text, match.index, match.index + match[0].length)) continue;
      if (!best || match.index < best.at) best = { entry, at: match.index };
      break;
    }
  }
  return best?.entry || null;
};

/** The well-known place where a listing is: the text of the post is trusted only for an event without a named venue. */
export const findListingVenue = ({ section, venueName, address, title, text }: {
  section: string; venueName?: unknown; address?: unknown; title?: unknown; text?: unknown;
}): Venue | null => findVenueByName(venueName)
  || findVenueInText(address)
  || (section === 'ads' || venueName ? null : findVenueInText(title))
  || (section === 'afisha' && !venueName ? findVenueInText(text) : null);

const NEAREST_DISTRICT_MAX_KM = 8;
const distanceKm = (a: GeoPoint, b: GeoPoint) =>
  Math.hypot((a.lat - b.lat) * 111, (a.lng - b.lng) * 111 * Math.cos(a.lat * Math.PI / 180));

const isInside = ({ lat, lng }: GeoPoint, ring: number[][]) => {
  let inside = false;
  for (let index = 0, previous = ring.length - 1; index < ring.length; previous = index, index += 1) {
    const [x1, y1] = ring[index];
    const [x2, y2] = ring[previous];
    if ((y1 > lat) !== (y2 > lat) && lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) inside = !inside;
  }
  return inside;
};

/** District of a map point. Between the outlines: the district named in the post, else the nearest one. */
export const districtOfPoint = (point: GeoPoint, named = '') => {
  const { districtOutlines, districtCenters } = getSiteSchema();
  const inside = Object.keys(districtOutlines).find(district => isInside(point, districtOutlines[district]));
  if (inside || named) return inside || named;
  const [nearest] = Object.entries(districtCenters)
    .map(([district, center]) => ({ district, km: distanceKm(point, center) }))
    .sort((a, b) => a.km - b.km);
  return nearest && nearest.km <= NEAREST_DISTRICT_MAX_KM ? nearest.district : '';
};
