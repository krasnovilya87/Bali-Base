// Telegram post -> site listing: contacts by code, then Gemini in two passes (section + subcategory, then every
// field of that subcategory), then validation against the site schema and merging of reposts.
import { askModel, type LogFn, type StopCheck } from './ai';
import { getSiteSchema, type SchemaField, type VehicleModel } from './schema';
import { ITEM_TITLE_KEYS, TITLE_RULES, unifiedTitle } from './titles';
import { districtOfPoint, findListingVenue } from './venues';
import { MOTORCYCLE_OTHER_MODEL_PREFIX } from '../../config/motorcycleCatalog';

export type TelegramSender = { type: string; id?: string; username?: string | null; name?: string | null; phone?: string | null; bot?: boolean };
export type TelegramPost = {
  key: string;
  channel: string;
  messageId: number;
  messageIds: number[];
  photoIds: number[];
  date: string;
  // When the post or page was published at its source; absent when the source does not say.
  // `date` above always has a value (for a site page without a date it is the time of the scan).
  publishedAt?: string;
  text: string;
  sender: TelegramSender | null;
  url: string;
  // Site sources: posts come from web pages, photos are image URLs instead of Telegram message ids.
  source?: 'telegram' | 'site';
  photoUrls?: string[];
};
export type Contacts = {
  authorUsername: string | null;
  authorName: string | null;
  authorId: string | null;
  phones: string[];
  usernames: string[];
  whatsapp: boolean;
  links: string[];
  emails: string[];
};
export { AiQuotaExhausted, AiQuotaExhausted as GeminiQuotaExhausted, ImportStopped, type LogFn, type StopCheck } from './ai';
export type Pass1 = Record<string, any>;
export type Pass2 = Record<string, any>;
export type Listing = Record<string, any>;

const BATCH_PASS1 = 12;
const BATCH_PASS2 = 6;
const RATES: Record<string, number> = { USD: 16_500, EUR: 18_000, RUB: 200 };
export const SECTIONS = ['ads', 'services', 'afisha', 'life', 'housing', 'transport', 'investments'] as const;
// Sections whose listings live in the housing / transport collections and need photos.
export const PROPERTY_SECTIONS = ['housing', 'transport', 'investments'] as const;
const SECTION_ALIASES: Record<string, string> = {
  market: 'ads', service: 'services', events: 'afisha', event: 'afisha', rent: 'housing', real_estate: 'investments', investment: 'investments'
};

// ---------- district (when the AI did not name one) ----------
// Spellings of the districts of area.geojson in posts (Latin and Cyrillic), plus well-known spots inside them.
const DISTRICT_NAMES: Record<string, string[]> = {
  Kuta: ['kuta', 'кута', 'legian', 'легиан'],
  seminyak: ['seminyak', 'семиньяк', 'семиняк'],
  canggu: ['canggu', 'changgu', 'чангу', 'чанггу', 'berawa', 'берава', 'pererenan', 'переренан', 'batu bolong', 'бату болонг'],
  seseh: ['seseh', 'сесе', 'сесех', 'cemagi', 'чемаги'],
  sanur: ['sanur', 'санур'],
  jimburan: ['jimbaran', 'jimburan', 'джимбаран'],
  uluwatu: ['uluwatu', 'улувату', 'bingin', 'бингин', 'pecatu', 'пекату', 'padang padang', 'паданг паданг', 'balangan', 'баланган'],
  nusa_dua: ['nusa dua', 'нуса дуа'],
  Ungasan: ['ungasan', 'унгасан'],
  denpasar: ['denpasar', 'денпасар'],
  ubud: ['ubud', 'убуд'],
  kintamani: ['kintamani', 'кинтамани'],
  lovina: ['lovina', 'ловина'],
  amed: ['amed', 'амед'],
  nusa_penida: ['nusa penida', 'нуса пенида', 'пенида'],
  ceningan: ['ceningan', 'ченинган'],
  lembongan: ['lembongan', 'лембонган'],
  gili_trawangan: ['gili trawangan', 'гили траванган'],
  gili_meno: ['gili meno', 'гили мено'],
  gili_air: ['gili air', 'гили эйр', 'гили аир'],
  kerobokan: ['kerobokan', 'керобокан']
};

// The district named first in the text, or ''.
export const findDistrictInText = (text: string, districts: string[]) => {
  const lower = text.toLowerCase();
  let best = { district: '', at: Infinity };
  for (const district of districts) {
    for (const name of DISTRICT_NAMES[district] || [district.replace(/_/g, ' ').toLowerCase()]) {
      const match = new RegExp(`(^|[^\\p{L}])${name.replace(/ /g, '[\\s-]+')}`, 'u').exec(lower);
      if (match && match.index < best.at) best = { district, at: match.index };
    }
  }
  return best.district;
};

// ---------- contacts (by code, no model) ----------

const PHONE_RE = /(?<![\w/])(\+?\d[\d\s\-().]{7,18}\d)(?![\w/])/g;
const WA_LINK_RE = /(?:wa\.me|api\.whatsapp\.com\/send\?phone=)\/?\+?(\d{8,15})/gi;
const USERNAME_RE = /(?<![\w.])@([A-Za-z][A-Za-z0-9_]{3,31})\b/g;
const TG_LINK_RE = /(?:https?:\/\/)?t\.me\/([A-Za-z][A-Za-z0-9_]{3,31})(?![/\w])/gi;
const LINK_RE = /https?:\/\/\S+|(?:instagram\.com|wa\.me|t\.me)\/\S+/gi;
const EMAIL_RE = /[\w.+-]+@[\w-]+\.[\w.]+/g;

const normalizePhone = (raw: string): string | null => {
  let digits = raw.replace(/\D/g, '');
  let hasPlus = raw.trim().startsWith('+');
  if (digits.startsWith('0') && !digits.startsWith('00') && digits.length >= 9 && digits.length <= 13) {
    return digits.startsWith('08') ? `+62${digits.slice(1)}` : null; // Indonesian mobile in local form
  }
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
    hasPlus = true;
  }
  if (digits.startsWith('62') && digits.length >= 10 && digits.length <= 14) return `+${digits}`;
  if (digits.startsWith('8') && digits.length >= 9 && digits.length <= 12 && !hasPlus) return `+62${digits}`;
  if (hasPlus && digits.length >= 10 && digits.length <= 15) return `+${digits}`;
  if (digits.startsWith('7') && digits.length === 11) return `+${digits}`; // Russian number without +
  return null;
};

const allMatches = (text: string, re: RegExp, group = 0) => [...text.matchAll(re)].map(match => match[group]);

export const extractContacts = (post: TelegramPost): Contacts => {
  const { text } = post;
  const phones: string[] = [];
  const addPhone = (phone: string | null) => {
    if (phone && !phones.includes(phone)) phones.push(phone);
  };
  allMatches(text, WA_LINK_RE, 1).forEach(raw => addPhone(normalizePhone(`+${raw}`)));
  for (const raw of allMatches(text.replace(LINK_RE, ' '), PHONE_RE, 1)) {
    if (/\d{1,2}[./]\d{1,2}[./]\d{2,4}/.test(raw)) continue; // a date, not a phone
    addPhone(normalizePhone(raw));
  }
  const usernames: string[] = [];
  for (const name of [...allMatches(text.replace(EMAIL_RE, ' '), USERNAME_RE, 1), ...allMatches(text, TG_LINK_RE, 1)]) {
    if (name.toLowerCase() !== post.channel.toLowerCase() && !usernames.includes(name)) usernames.push(name);
  }
  const sender = post.sender || { type: 'unknown' };
  if (sender.phone) phones.push(sender.phone);
  return {
    authorUsername: sender.type === 'user' && !sender.bot ? sender.username || null : null,
    authorName: sender.name || null,
    authorId: sender.id || null,
    phones,
    usernames,
    whatsapp: /whats\s?app|ватсап|вотсап|wa\.me|\bwa\b/i.test(text),
    links: [...new Set(allMatches(text, LINK_RE))].sort(),
    emails: [...new Set(allMatches(text, EMAIL_RE))].sort()
  };
};

export const hasContact = (contacts: Contacts) => Boolean(contacts.authorUsername || contacts.phones.length || contacts.usernames.length);

// ---------- AI (see ai.ts) ----------

// ---------- pass 1: section and subcategory ----------

const treeText = () => {
  const schema = getSiteSchema();
  const lines = ["MARKET (section 'ads') - selling PERSONAL items/goods by a private person. subCategory is one of the ids "
    + "listed after a group name (e.g. 'phones', 'surfing', 'ads_scooters'), NEVER the group name itself:"];
  const groups = new Map<string, string[]>();
  for (const item of schema.ads.subcategories) {
    groups.set(item.group, [...(groups.get(item.group) || []), `${item.id} (${item.label})`]);
  }
  groups.forEach((items, group) => lines.push(`  ${group}: ${items.join(', ')}`));
  lines.push("SERVICES (section 'services') - someone offers a service. subCategory id -> serviceSubcategory ids:");
  for (const item of schema.services.subcategories) {
    lines.push(`  ${item.id} (${item.label}): ${item.subcategories.map(sub => sub.id.split('.').slice(1).join('.')).join(', ')}`);
  }
  lines.push("AFISHA (section 'afisha') - an event with a date: party, concert, workshop, retreat, tour... subCategory ids: "
    + schema.afisha.subcategories.map(item => `${item.id} (${item.label})`).join(', '));
  lines.push("LIFE (section 'life') - community posts: vacancies, looking for company, family, sport partners, hobbies, "
    + 'animals (incl. giving away pets), help requests, lost & found, warnings. subCategory ids: '
    + schema.life.subcategories.map(item => `${item.id} (${item.label})`).join(', '));
  lines.push("HOUSING (section 'housing') - renting OUT a place to live: villa, house, apartment, room, guesthouse (daily, "
    + 'monthly or yearly rent). subCategory ids: ' + schema.housing.subcategories.map(item => `${item.id} (${item.label})`).join(', '));
  lines.push("TRANSPORT (section 'transport') - renting OUT a scooter, motorbike or car (rent, not sale). subCategory ids: "
    + schema.transport.subcategories.map(item => `${item.id} (${item.label})`).join(', '));
  lines.push("INVESTMENTS (section 'investments') - SELLING real estate (villa, house, apartment, land, commercial property), "
    + 'a long leasehold of land/property, or a ready business. subCategory ids: '
    + schema.investments.subcategories.map(item => `${item.id} (${item.label})`).join(', '));
  return lines.join('\n');
};

const pass1Rules = () => `You sort Telegram posts from Bali expat chats into sections of the BaliBase site.

${treeText()}

REJECT (section 'reject') with a short reject_reason in English when the post is:
- "buy / looking for / need / rent wanted" requests (items, a villa, a bike...) -> "wanted"
- currency exchange, crypto, money transfer -> "exchange"
- an advert for a channel/chat/group, spam, or meaningless/too short text -> "spam"
- selling by a shop/business many different new goods (not a personal item) -> "shop"
- anything that fits no section -> "other"
Note: a business offering a SERVICE goes to services (not reject). Selling a vehicle is market; renting one out is
transport. Renting out a place is housing; selling property, land or a business is investments.
"Продам X" / "for sale X" about one or a few personal items is ALWAYS market, even if the text is very short
or the seller also accepts an exchange.

For every post return an object:
{"i": <post index>, "section": "ads|services|afisha|life|reject", "reject_reason": "...or null",
 "subCategory": "<id from the lists above or null>",
 "serviceSubcategory": "<for services: the sub id from the list, e.g. 'cleaning', else null>",
 "title": "<short headline, max 60 chars, in the post's language, no emoji, e.g. 'iPhone 14 Pro 256GB'>",
 "price": <number exactly as written, or null>, "currency": "IDR|USD|EUR|RUB|null",
 "price_note": "<'negotiable', 'free', 'from', 'per hour', 'per lesson' or null>",
 "price_period": "<for housing/transport rent: 'day', 'week', 'month' or 'year' the price is for; else null>",
 "district": "<one of ${JSON.stringify(getSiteSchema().districts)} if the text names the area (Canggu, Ubud...), else null>",
 "language": "<ru|en|id|other: language of the post>"}
Price rules: "2.5jt" / "2,5 juta" / "2.5 млн" / "2.5 mln" / "2.5🍋" / "2.5 лимона" -> 2500000 IDR; "250k"/"250к"/"250rb" -> 250000 IDR; "$300" -> 300 USD.
If several items with different prices, take the main/first item's price. Give away for free -> price 0, price_note "free".
Answer with a JSON array, one object per post, same order.`;

const normalizeSection = (info: Pass1): Pass1 => ({ ...info, section: SECTION_ALIASES[info.section] || info.section });

export const runPass1 = async (
  posts: TelegramPost[],
  save: (batch: Record<string, Pass1>) => Promise<void>,
  log: LogFn,
  checkStop: StopCheck
) => {
  const rules = pass1Rules();
  for (let start = 0; start < posts.length; start += BATCH_PASS1) {
    const chunk = posts.slice(start, start + BATCH_PASS1);
    const listing = chunk
      .map((post, index) => `### POST ${index}\nphotos: ${post.photoIds.length}\n${post.text.slice(0, 2500) || '(no text)'}`)
      .join('\n\n');
    const answer = await askModel(`${rules}\n\nPOSTS:\n${listing}`, log, checkStop);
    const batch: Record<string, Pass1> = {};
    for (const item of Array.isArray(answer) ? answer : []) {
      const post = chunk[Number(item?.i)];
      if (post) batch[post.key] = normalizeSection(item);
    }
    await save(batch);
    log(`  pass 1: ${Math.min(start + BATCH_PASS1, posts.length)}/${posts.length}`);
  }
};

// ---------- pass 2: subcategory fields ----------

const fieldsText = (fields: SchemaField[]) => fields.map(field => {
  let line = `- ${field.id} (${field.label}${field.unit ? `, ${field.unit}` : ''})`;
  line += field.options?.length
    ? `${field.multiple ? ' multiple of: ' : ' one of: '}${field.options.map(option => option.value).join(', ')}`
    : ` ${field.kind}`;
  if (field.productTypes?.length) line += ` [only for productType ${field.productTypes.join(', ')}]`;
  return line;
}).join('\n');

const list = (values: string[]) => JSON.stringify(values);

// Field instructions for pass 2 and the attribute fields used to validate the answer.
const sectionSchema = (section: string, sub: string): { text: string; fields: SchemaField[] } => {
  const schema = getSiteSchema();
  if (section === 'ads') {
    const item = schema.ads.subcategories.find(candidate => candidate.id === sub);
    const fields = item?.fields || [];
    const common = schema.ads.common;
    const types = item?.productTypes.map(type => type.value).join(', ') || '';
    const brands = item?.brands.join(', ') || '';
    const models = Object.entries(item?.models || {})
      .filter(([, names]) => names.length)
      .map(([brand, names]) => `${brand}: ${names.join(', ')}`)
      .join('; ');
    return {
      fields,
      text: `Item for sale, subCategory ${sub}.
Top-level keys:
- classifiedCondition: one of ${list(common.condition)}
- classifiedFulfillment: array of ${list(common.fulfillment)} (pickup if the buyer must come; delivery_available if seller delivers)
- classifiedAudience: one of ${list(common.audience)} (clothes, shoes, sport gear for whom)
- classifiedLevel: one of ${list(common.level)} (sport gear level)
- classifiedUrgentSale: true if "urgent/срочно/before leaving/отъезд"
${types ? `- classifiedProductType: one of ${types}` : ''}
- itemTitle: what exactly is sold, as a catalog title: brand, model and the key spec, no adjectives or price
  (e.g. "Apple iPhone 15 Pro 256 GB", "Honda PCX 160 2022", "IKEA KALLAX shelf"); in English letters
${ITEM_TITLE_KEYS}
attributes keys (classified_brand: brand name${brands ? `, prefer one of: ${brands}` : ''}; classified_model: model${models ? `, prefer the catalog spelling: ${models}` : ''}; classified_purchase_year):
${fieldsText(fields)}`
    };
  }
  if (section === 'services') {
    const common = schema.services.common;
    return {
      fields: [],
      text: `Service offer, subCategory ${sub}.
Top-level keys:
${TITLE_RULES.services}
- serviceFormats: array of ${list(common.formats)} (provider_place = at the master's place; client_visit = comes to you)
- serviceLanguages: array of ${list(common.languages)}
- servicePriceType: one of ${list(common.priceType)}
- serviceAvailability: array of ${list(common.availability)}
- serviceProviderType: one of ${list(common.providerType)}
- serviceDistricts: array of ${list(schema.districts)} where the service is provided (empty if not stated)
- serviceExperienceYears: number
- serviceFreeConsultation: true/false
- serviceUrgentAvailable: true/false
- serviceLicensed / serviceCertified: true if the text says licensed / has certificates
attributes: {}`
    };
  }
  if (section === 'afisha') {
    const item = schema.afisha.subcategories.find(candidate => candidate.id === sub);
    const fields = [...schema.afisha.common, ...(item?.fields || [])];
    return {
      fields,
      text: `Event, subCategory ${sub}.
Top-level keys:
${TITLE_RULES.afisha}
- eventDate: "YYYY-MM-DD" date of the event (the post was published on {posted}; resolve "tomorrow", "Saturday" etc. from it; null if no date)
- eventEndDate: "YYYY-MM-DD" for multi-day events, else null
- venueName: name of the place where the event is held (club, beach club, cafe, studio, e.g. 'Savaya', 'Nuanu') as written in the post, or null
- address: address or area text or null
attributes keys (afisha_start_time as "HH:MM"; afisha_registration_url only a real http link):
${fieldsText(fields)}`
    };
  }
  if (section === 'housing') {
    const options = schema.housing.options;
    return {
      fields: [],
      text: `Place for rent, subCategory ${sub}.
Top-level keys:
- propertyName: the property's own name as it appears on Google Maps (e.g. "Villa Alicante", "Alex Villas 4"),
  only when the text names it; else null
- housingType: one of ${list(options[`housingType.${sub}`] || [])}
- bedroomsCount: number of bedrooms
- roomsTotal: number of rooms/units offered (for a guesthouse), else leave out
- pricePerDay / pricePerMonth: rent in IDR when written for a day / a month (convert "15jt" -> 15000000)
- listingDepositAmount: deposit in IDR
- poolType: one of ${list(options.poolType)}
- kitchenType: one of ${list(options.kitchenType)}
- territoryType: one of ${list(options.territoryType)}
- viewType: one of ${list(options.viewType)}
- cleaningFrequency: one of ${list(options.cleaningFrequency)}
- internetSpeed: Mb/s number
- amenities: array of ${list(options.amenities)}
- extraOptions: array of ${list(options.extraOptions)}
- bedTypes: array of ${list(options.bedTypes)} (single_1 / single_2 = one or two single beds)
- bathroomType: one of ${list(options.bathroomType)}
- bathroomOptions: array of ${list(options.bathroomOptions)}
- wallMaterial: one of ${list(options.wallMaterial)} (wood = wooden house, joglo, bamboo)
- distanceToSeaMinutes: minutes by bike to the beach/ocean when stated
- address: address or area text or null
attributes: {}`
    };
  }
  if (section === 'transport') {
    const options = schema.transport.options;
    return {
      fields: [],
      text: `Vehicle for rent, subCategory ${sub}.
Top-level keys:
- vehicleModel: the catalog value of the vehicle, one of: ${(schema.transport.models[sub] || []).map(model => `${model.value} = ${model.brand} ${model.label}`).join('; ')}.
  If the vehicle is not in this list: null, and give vehicleBrand / vehicleModelName instead
- vehicleBrand: brand as written (only when vehicleModel is null)
- vehicleModelName: model as written (only when vehicleModel is null)
- vehicleYear: production year (number) when stated
- vehicleColor: one of ${list(options.vehicleColor)}
- vehicleEngineDisplacementCc: engine cc number
- vehicleModelQuantity: how many such vehicles are offered
- pricePerDay / pricePerMonth: rent in IDR when written for a day / a month
- listingDepositAmount: deposit in IDR
- vehicleTransmission: one of ${list(options.vehicleTransmission)}
- vehicleFuelType: one of ${list(options.vehicleFuelType)}
- vehicleDriverOption: one of ${list(options.vehicleDriverOption)}
- sellerType: one of ${list(options.sellerType)} (company = rental shop)
- freeDeliveryToAddress: true if free delivery is offered
- insurance / surfRack / childSeat: true when stated${sub === 'cars' ? `
- vehicleLuggageCapacity: one of ${list(options.vehicleLuggageCapacity)} (suitcases)
- airbag / rearCamera / parkingSensors / sunroof / leatherInterior / roofRack: true when stated` : ''}
attributes: {}`
    };
  }
  if (section === 'investments') {
    const fields = schema.investments.subcategories.find(candidate => candidate.id === sub)?.fields || [];
    return {
      fields,
      text: `Property or business for sale, subCategory ${sub}.
Top-level keys:
- propertyName: the property's own name as it appears on Google Maps (e.g. "Villa Alicante"), only when the text names it; else null
- address: address or area text or null
attributes keys (money in IDR, areas in sqm; "are" = 100 sqm):
${fieldsText(fields)}`
    };
  }
  const item = schema.life.subcategories.find(candidate => candidate.id === sub);
  const fields = item?.fields || [];
  return { fields, text: `Community post, subCategory ${sub}.\nTop-level keys:\n${TITLE_RULES.life}\nattributes keys:\n${fieldsText(fields) || '(none)'}` };
};

const PASS2_RULES = `Fill structured fields of BaliBase listings from Telegram posts.
Use facts written in the post. You may also fill what follows directly from the text or from the named model
(a scooter is automatic; "villa with private pool" -> poolType private; a known model has its usual engine size),
but never invent: if a value is neither stated nor obvious, leave the key out.
Fill every listed key you can: the site filters search by them.
For option fields use exactly the given option values. Numbers are plain numbers (no units).
Also return "description": the post text cleaned for a listing card - keep all facts, remove greetings, hashtags,
channel adverts and repeated emoji; keep the original language; keep line breaks.
Return a JSON array: [{"i": <post index>, "description": "...", <top-level keys>..., "attributes": {...}}].`;

export const runPass2 = async (
  items: Array<TelegramPost & { section: string; subCategory: string }>,
  save: (batch: Record<string, Pass2>) => Promise<void>,
  log: LogFn,
  checkStop: StopCheck
) => {
  const groups = new Map<string, typeof items>();
  items.forEach(item => {
    const groupKey = `${item.section}|${item.subCategory}`;
    groups.set(groupKey, [...(groups.get(groupKey) || []), item]);
  });
  let done = 0;
  for (const group of groups.values()) {
    const { text: instructions } = sectionSchema(group[0].section, group[0].subCategory);
    for (let start = 0; start < group.length; start += BATCH_PASS2) {
      const chunk = group.slice(start, start + BATCH_PASS2);
      const listing = chunk
        .map((post, index) => `### POST ${index} (published ${post.date.slice(0, 10)})\n${post.text.slice(0, 3000)}`)
        .join('\n\n');
      const prompt = `${PASS2_RULES}\n\n${instructions.replace('{posted}', chunk[0].date.slice(0, 10))}\n\nPOSTS:\n${listing}`;
      const answer = await askModel(prompt, log, checkStop);
      const batch: Record<string, Pass2> = {};
      for (const row of Array.isArray(answer) ? answer : []) {
        const post = chunk[Number(row?.i)];
        if (post) batch[post.key] = row;
      }
      await save(batch);
      done += chunk.length;
      log(`  pass 2: ${done}/${items.length}`);
    }
  }
};

// ---------- validation and listing build ----------

// Site listing id of a collected post: "tg-<channel>-<message>" for Telegram, "site-<source>-<hash>" for web pages.
export const listingIdForPost = (post: Pick<TelegramPost, 'key' | 'source'>) =>
  `${post.source === 'site' ? 'site' : 'tg'}-${post.key}`;

const EXTRA_FIELDS: Record<string, SchemaField> = {
  classified_brand: { id: 'classified_brand', label: 'Brand', kind: 'text' },
  classified_model: { id: 'classified_model', label: 'Model', kind: 'text' },
  classified_purchase_year: { id: 'classified_purchase_year', label: 'Purchase year', kind: 'number' }
};

const cleanAttributes = (raw: unknown, fields: SchemaField[], productType: string | null) => {
  const byId: Record<string, SchemaField> = { ...Object.fromEntries(fields.map(field => [field.id, field])), ...EXTRA_FIELDS };
  const clean: Record<string, string | number | boolean | string[]> = {};
  for (const [fieldId, value] of Object.entries((raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>)) {
    const field = byId[fieldId];
    if (!field || value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length)) continue;
    if (field.productTypes?.length && !field.productTypes.includes(productType || '')) continue;
    const options = new Set((field.options || []).map(option => option.value));
    if (options.size) {
      const values = (Array.isArray(value) ? value : [value]).map(String).filter(item => options.has(item));
      if (values.length) clean[fieldId] = field.multiple ? values : values[0];
    } else if (field.kind === 'number') {
      const number = Number(String(value).replace(',', '.'));
      if (Number.isFinite(number)) clean[fieldId] = number;
    } else if (field.kind === 'boolean') {
      clean[fieldId] = Boolean(value);
    } else if (typeof value !== 'object') {
      clean[fieldId] = String(value).trim();
    }
  }
  return clean;
};

const pick = (value: unknown, allowed: string[]) => (typeof value === 'string' && allowed.includes(value) ? value : undefined);
const pickMany = (value: unknown, allowed: string[]) => {
  const values = (Array.isArray(value) ? value : value ? [value] : []).filter((item): item is string => allowed.includes(item));
  return values.length ? values : undefined;
};

// A phone number written in the post is sometimes taken for the price (082235219950 -> 82 235 219 950 Rp,
// "+62 881 038 642 358" -> 62 881 038 642 358 Rp). These are the digit forms of the post's phones a price
// can come out as: with the country code, and without it and without the leading 0.
export const phoneDigitForms = (contacts: Pick<Contacts, 'phones'>) => {
  const forms = new Set<string>();
  for (const phone of contacts.phones || []) {
    const digits = String(phone).replace(/\D/g, '');
    if (digits.length < 8) continue;
    forms.add(digits);
    if (digits.startsWith('62')) forms.add(digits.slice(2));
    if (digits.startsWith('0')) forms.add(digits.slice(1));
  }
  return forms;
};

export const isPhoneNumberPrice = (value: unknown, phoneForms: Set<string>) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 10_000_000) return false;
  const digits = String(Math.round(number));
  for (const form of phoneForms) {
    if (digits === form) return true;
    // A part of the number, or the number with a digit more (two numbers run together).
    if (digits.length >= 8 && (form.includes(digits) || digits.includes(form))) return true;
  }
  return false;
};

// Rent above these is not a real price (a phone number, a sale price or digits run together).
const MAX_RENT_PER_DAY_IDR = 100_000_000;
const MAX_RENT_PER_MONTH_IDR = 3_000_000_000;

const priceIdr = (info: Pass1) => {
  const { price } = info;
  if (typeof price !== 'number' || price <= 0) return 0;
  return Math.round(price * (RATES[info.currency] || 1));
};

const priceText = (info: Pass1) => {
  const { price } = info;
  if (info.price_note === 'free' || price === 0) return 'Free';
  if (typeof price !== 'number') return info.price_note === 'negotiable' ? 'Negotiable' : '—';
  const symbol = ({ USD: '$', EUR: '€', RUB: '₽' } as Record<string, string>)[info.currency];
  const amount = Number.isInteger(price) ? price.toLocaleString('en-US').replace(/,/g, ' ') : String(price);
  const text = symbol ? `${symbol}${amount}` : `Rp ${amount}`;
  return info.price_note === 'from' ? `from ${text}` : text;
};

// Price written in the post text, used when the model did not return one. Handles "23.900.000idr",
// "1.200.000 IDR", "2.5jt", "250k", "$300"; the amount after a price word ("цена", "за", "продаю") wins.
const NUMBER = '\\d{1,3}(?:[.,\\s]\\d{3})+|\\d+(?:[.,]\\d+)?';
const MULTIPLIER: Record<string, number> = { jt: 1e6, juta: 1e6, млн: 1e6, mln: 1e6, m: 1e6, лям: 1e6, лимон: 1e6, k: 1e3, к: 1e3, rb: 1e3, тыс: 1e3 };
const IDR_RE = new RegExp(`(${NUMBER})\\s*(idr|rp\\.?|rupiah|руп\\w*|jt|juta|млн|mln|лям\\w*|лимон\\w*|m|k|к|rb|тыс\\w*)(?![a-zа-яё])`, 'gi');
const USD_RE = new RegExp(`(?:\\$|usd)\\s?(${NUMBER})`, 'gi');
// Rent written as "150 day", "150/day", "100rb/hari": three digits before "day" mean thousands of rupiah.
const PER_DAY_RE = /(?<![\d.,])(\d{3})\s*(?:k|к|rb|ribu)?\s*(?:\/|per\s*|a\s*)?\s*(?:day|hari|день|сутки)(?![a-zа-яё])/gi;
const PRICE_WORD_RE = /(цена|стоит|продаю|продам|отдам|за|price|harga|sell|for)\W*$/i;

const toNumber = (raw: string) => {
  const digits = raw.replace(/\s/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(digits)) return Number(digits.replace(/[.,]/g, ''));
  return Number(digits.replace(',', '.'));
};

// A plain number that reads as a phone: starts with + or 0 and has 9+ digits ("+62 812...", "0812...").
const looksLikeWrittenPhone = (text: string, index: number, raw: string) => {
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 9) return false;
  return digits.startsWith('0') || /\+\s*$/.test(text.slice(Math.max(0, index - 2), index));
};

export const priceFromText = (text: string, phoneForms: Set<string> = new Set()) => {
  const found: Array<{ value: number; currency: 'IDR' | 'USD'; index: number }> = [];
  for (const match of text.matchAll(IDR_RE)) {
    const unit = match[2].toLowerCase();
    const value = toNumber(match[1]) * (MULTIPLIER[unit] || 1);
    if (value >= 10_000) found.push({ value, currency: 'IDR', index: match.index ?? 0 });
  }
  for (const match of text.matchAll(PER_DAY_RE)) {
    found.push({ value: Number(match[1]) * 1000, currency: 'IDR', index: match.index ?? 0 });
  }
  found.sort((a, b) => a.index - b.index);
  for (const match of text.matchAll(USD_RE)) {
    const value = toNumber(match[1]);
    if (value >= 1 && value <= 100_000) found.push({ value, currency: 'USD', index: match.index ?? 0 });
  }
  if (!found.length) {
    // A plain amount with thousand separators and no unit, e.g. "Продаю за 2.800.000".
    for (const match of text.matchAll(new RegExp(`(?<![\\d.,])(${NUMBER})(?![\\d])`, 'g'))) {
      const value = toNumber(match[1]);
      if (looksLikeWrittenPhone(text, match.index ?? 0, match[1])) continue;
      if (value >= 100_000) found.push({ value, currency: 'IDR', index: match.index ?? 0 });
    }
  }
  for (let i = found.length - 1; i >= 0; i -= 1) {
    if (found[i].currency === 'IDR' && isPhoneNumberPrice(found[i].value, phoneForms)) found.splice(i, 1);
  }
  if (!found.length) return null;
  const priced = found.find(item => PRICE_WORD_RE.test(text.slice(Math.max(0, item.index - 20), item.index))) || found[0];
  const { value, currency } = priced;
  const pricePerDay = currency === 'USD' ? Math.round(value * RATES.USD) : Math.round(value);
  const amount = Number.isInteger(value) ? value.toLocaleString('en-US').replace(/,/g, ' ') : String(value);
  return { value, currency, pricePerDay, priceText: currency === 'USD' ? `$${amount}` : `Rp ${amount}` };
};

const FALLBACK_SUBCATEGORY: Record<string, string> = {
  ads: 'other_ads', services: 'other_services', afisha: 'afisha_other', life: 'life_other',
  housing: 'entire_place', transport: 'scooters', investments: 'villas'
};
const PERIOD_DAYS: Record<string, number> = { day: 1, week: 7, month: 30, year: 365 };
const positive = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : undefined;
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const shortText = (value: unknown, max = 60) => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined);
const words = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9а-яё]+/g, ' ').trim()} `;

// The catalog vehicle named in the text: the longest catalog name found at a word start ("nmax 155" -> nmax).
export const findVehicle = (models: VehicleModel[], text: string) => {
  const spaced = words(text);
  const compact = spaced.replace(/ /g, '');
  let best: VehicleModel | undefined;
  for (const model of models) {
    const name = words(model.label).trim();
    // A name starts a word and ends at a space or a digit ("pcx160" yes, "advance" not ADV).
    const atWord = spaced.includes(` ${name} `) || new RegExp(` ${name}\\d`).test(spaced);
    const found = atWord || (name.length >= 5 && compact.includes(name.replace(/ /g, '')));
    if (found && (!best || name.length > words(best.label).trim().length)) best = model;
  }
  return best;
};

// The catalog spelling of a brand ("apple" -> "Apple"), or the brand as written.
const catalogBrand = (brand: unknown, brands: string[]) => {
  const value = shortText(brand, 40);
  return value ? brands.find(name => name.toLowerCase() === value.toLowerCase()) || value : undefined;
};

export const buildListing = (post: TelegramPost, contacts: Contacts, rawInfo: Pass1, details: Pass2): { listing?: Listing; reason?: string } => {
  const schema = getSiteSchema();
  const info = normalizeSection(rawInfo);
  const phoneForms = phoneDigitForms(contacts);
  // The model sometimes takes a phone number for the price; such a price is dropped.
  if (isPhoneNumberPrice(priceIdr(info), phoneForms) || isPhoneNumberPrice(info.price, phoneForms)) info.price = null;
  // The model sometimes leaves the price out; the price written in the text is used then.
  if (!priceIdr(info) && info.price_note !== 'free' && info.price !== 0) {
    const fromText = priceFromText(post.text, phoneForms);
    if (fromText) {
      info.price = fromText.value;
      info.currency = fromText.currency;
    }
  }
  const section: string = info.section;
  if (!(SECTIONS as readonly string[]).includes(section)) return { reason: info.reject_reason || 'other' };
  const validSubs = (section === 'ads' ? schema.ads.subcategories
    : section === 'services' ? schema.services.subcategories
      : section === 'afisha' ? schema.afisha.subcategories
        : section === 'housing' ? schema.housing.subcategories
          : section === 'transport' ? schema.transport.subcategories
            : section === 'investments' ? schema.investments.subcategories
              : schema.life.subcategories).map(item => item.id);
  const sub: string = validSubs.includes(info.subCategory) ? info.subCategory : FALLBACK_SUBCATEGORY[section];

  const price = priceIdr(info);
  const isFree = info.price_note === 'free' || info.price === 0;
  if (!hasContact(contacts)) return { reason: 'no_contact' };
  const isProperty = (PROPERTY_SECTIONS as readonly string[]).includes(section);
  if (section === 'ads' || isProperty) {
    if (!post.photoIds.length && !post.photoUrls?.length) return { reason: 'no_photo' };
  }
  if (section === 'ads' && !price && !isFree) return { reason: 'no_price' };
  // Rent: the price is for the period written in the post; the card shows a daily and a monthly price.
  let rent: { pricePerDay: number; pricePerMonth?: number } | null = null;
  if (section === 'housing' || section === 'transport') {
    const days = PERIOD_DAYS[String(info.price_period || '')] || (section === 'housing' && price >= 3_000_000 ? 30 : 1);
    const realRent = (value: number | undefined, max: number) => (
      value && value <= max && !isPhoneNumberPrice(value, phoneForms) ? value : undefined
    );
    const perDay = realRent(positive(details.pricePerDay), MAX_RENT_PER_DAY_IDR)
      || realRent(price && days === 1 ? price : price ? Math.round(price / days) : 0, MAX_RENT_PER_DAY_IDR)
      || 0;
    const perMonth = realRent(positive(details.pricePerMonth), MAX_RENT_PER_MONTH_IDR)
      || realRent(price && days >= 30 ? Math.round(price * 30 / days) : undefined, MAX_RENT_PER_MONTH_IDR);
    if (!perDay && !perMonth) return { reason: 'no_price' };
    rent = { pricePerDay: perDay || Math.round((perMonth || 0) / 30), pricePerMonth: perMonth };
  }

  const { fields } = sectionSchema(section, sub);
  // The map point is the well-known place named in the post, else the centre of the district.
  const eventVenue = section === 'afisha' ? shortText(details.venueName, 120) : undefined;
  const venue = findListingVenue({ section, venueName: eventVenue, address: details.address, title: info.title, text: post.text });
  const namedDistrict = schema.districts.includes(info.district)
    ? info.district
    : findDistrictInText(`${info.title || ''}\n${details.address || ''}\n${post.text}`, schema.districts);
  const district = venue ? districtOfPoint(venue.point, namedDistrict) : namedDistrict;
  const locationCoords = venue?.point || schema.districtCenters[district];
  const username = contacts.authorUsername || contacts.usernames[0] || undefined;
  const listing: Listing = {
    id: listingIdForPost(post),
    ownerId: 'telegram-import',
    importSource: post.source === 'site' ? 'site' : 'telegram',
    category: section,
    subCategory: sub,
    title: String(info.title || post.text.slice(0, 60)).trim(),
    description: String(details.description || post.text).trim(),
    district,
    ...(locationCoords ? { locationCoords } : {}),
    // An event place that is not in venues.ts is looked up before the upload (venueLookup.ts); not saved.
    venueQuery: venue ? undefined : eventVenue,
    address: details.address || '',
    images: [],
    photoIds: post.photoIds,
    photoChannel: post.channel,
    photoUrls: post.photoUrls || [],
    pricePerDay: price,
    priceText: priceText(info),
    priceOriginal: { amount: info.price ?? null, currency: info.currency ?? null, note: info.price_note ?? null },
    telegramUsername: username,
    whatsappNumber: contacts.phones[0] || '',
    ownerName: contacts.authorName || (username ? `@${username}` : ''),
    contacts,
    status: 'moderation',
    isApproved: false,
    isNew: true,
    rating: 0,
    reviewsCount: 0,
    reviews: [],
    hasDropPrice: false,
    clicksCount: 0,
    viewsCount: 0,
    yearBuilt: 'other',
    interiorStyle: 'basic',
    createdAt: post.date,
    // Shown on the listing as its publication date; only set when the source gave a real date.
    sourcePublishedAt: post.source === 'site' ? post.publishedAt : (post.publishedAt || post.date),
    sourceUrl: post.url,
    sourceChannel: post.channel,
    sourceMessageId: post.messageId,
    language: info.language
  };

  if (section === 'ads') {
    const common = schema.ads.common;
    const item = schema.ads.subcategories.find(candidate => candidate.id === sub)!;
    const types = item.productTypes.map(type => type.value);
    const productType = types.includes(details.classifiedProductType) ? details.classifiedProductType : null;
    Object.assign(listing, {
      classifiedCondition: pick(details.classifiedCondition, common.condition),
      classifiedFulfillment: pickMany(details.classifiedFulfillment, common.fulfillment),
      classifiedAudience: pick(details.classifiedAudience, common.audience),
      classifiedLevel: pick(details.classifiedLevel, common.level),
      classifiedUrgentSale: details.classifiedUrgentSale ? true : undefined,
      classifiedProductType: productType || undefined,
      classifiedAttributes: cleanAttributes(details.attributes, fields, productType)
    });
    const attributes = listing.classifiedAttributes as Record<string, unknown>;
    const brand = catalogBrand(attributes.classified_brand, item.brands);
    if (brand) attributes.classified_brand = brand;
    // The title says what exactly is sold, in the catalog's words.
    const model = shortText(attributes.classified_model, 40);
    const itemTitle = shortText(details.itemTitle, 80)
      || (model ? [brand && !model.toLowerCase().startsWith(brand.toLowerCase()) ? brand : '', model].filter(Boolean).join(' ') : '');
    if (itemTitle) listing.title = itemTitle;
  } else if (section === 'services') {
    const common = schema.services.common;
    const serviceSub = String(info.serviceSubcategory || '');
    const full = serviceSub ? `${sub}.${serviceSub.split('.').pop()}` : '';
    const allowed = new Set(schema.services.subcategories.find(group => group.id === sub)?.subcategories.map(item => item.id) || []);
    Object.assign(listing, {
      serviceSubcategory: allowed.has(full) ? full : allowed.has(`${sub}.other`) ? `${sub}.other` : undefined,
      serviceFormats: pickMany(details.serviceFormats, common.formats),
      serviceLanguages: pickMany(details.serviceLanguages, common.languages),
      servicePriceType: pick(details.servicePriceType, common.priceType),
      serviceAvailability: pickMany(details.serviceAvailability, common.availability),
      serviceProviderType: pick(details.serviceProviderType, common.providerType) || 'private_specialist',
      serviceDistricts: pickMany(details.serviceDistricts, schema.districts),
      serviceExperienceYears: typeof details.serviceExperienceYears === 'number' ? details.serviceExperienceYears : undefined,
      serviceFreeConsultation: details.serviceFreeConsultation === true || undefined,
      serviceUrgentAvailable: details.serviceUrgentAvailable === true || undefined,
      serviceLicensed: details.serviceLicensed === true || undefined,
      serviceCertified: details.serviceCertified === true || undefined
    });
  } else if (section === 'housing') {
    const options = schema.housing.options;
    Object.assign(listing, rent, {
      bedroomsCount: positive(details.bedroomsCount),
      roomsTotal: positive(details.roomsTotal),
      listingDepositAmount: isPhoneNumberPrice(details.listingDepositAmount, phoneForms) ? undefined : positive(details.listingDepositAmount),
      poolType: pick(details.poolType, options.poolType),
      kitchenType: pick(details.kitchenType, options.kitchenType),
      territoryType: pick(details.territoryType, options.territoryType),
      viewType: pick(details.viewType, options.viewType),
      cleaningFrequency: pick(details.cleaningFrequency, options.cleaningFrequency),
      internetSpeed: positive(details.internetSpeed),
      amenities: pickMany(details.amenities, options.amenities),
      extraOptions: pickMany(details.extraOptions, options.extraOptions),
      housingType: pick(details.housingType, options[`housingType.${sub}`] || []),
      bedTypes: pickMany(details.bedTypes, options.bedTypes),
      bedType: pickMany(details.bedTypes, options.bedTypes)?.[0],
      bathroomType: pick(details.bathroomType, options.bathroomType),
      bathroomOptions: pickMany(details.bathroomOptions, options.bathroomOptions),
      wallMaterial: pick(details.wallMaterial, options.wallMaterial),
      distanceToSeaMinutes: positive(details.distanceToSeaMinutes)
    });
    const rooms = positive(details.roomsTotal);
    if (rooms) listing.densityType = rooms <= 4 ? 'cozy' : rooms <= 10 ? 'medium' : 'large';
    // The title is the property's name as on Google when the post gives it.
    const propertyName = shortText(details.propertyName, 80);
    if (propertyName) listing.title = propertyName;
  } else if (section === 'transport') {
    const options = schema.transport.options;
    // The filters compare vehicleModel with the catalog value: take it from the answer or find it in the text.
    const catalog = schema.transport.models[sub] || [];
    const model = catalog.find(candidate => candidate.value === details.vehicleModel)
      || findVehicle(catalog, `${info.title || ''}\n${details.vehicleModelName || ''}\n${post.text}`);
    const brand = model?.brand || shortText(details.vehicleBrand, 40);
    const modelName = model?.label || shortText(details.vehicleModelName, 40) || shortText(details.vehicleModel, 40);
    const statedCc = positive(details.vehicleEngineDisplacementCc);
    const cc = model?.cc.length === 1 ? model.cc[0] : statedCc && (!model || model.cc.includes(statedCc)) ? statedCc : model?.cc[0];
    const year = positive(details.vehicleYear);
    const validYear = year && year >= 1980 && year <= new Date().getFullYear() + 1 ? year : undefined;
    const luggage = pick(String(details.vehicleLuggageCapacity ?? ''), options.vehicleLuggageCapacity);
    Object.assign(listing, rent, {
      vehicleBrand: brand,
      vehicleModel: model?.value
        || (modelName ? (sub === 'motorcycles' ? `${MOTORCYCLE_OTHER_MODEL_PREFIX}${modelName}` : modelName.toLowerCase()) : undefined),
      vehicleEngineDisplacementCc: cc,
      vehicleColor: pick(details.vehicleColor, options.vehicleColor),
      vehicleLuggageCapacity: sub === 'cars' && luggage ? Number(luggage) : undefined,
      airbag: sub === 'cars' && details.airbag === true || undefined,
      rearCamera: sub === 'cars' && details.rearCamera === true || undefined,
      parkingSensors: sub === 'cars' && details.parkingSensors === true || undefined,
      sunroof: sub === 'cars' && details.sunroof === true || undefined,
      leatherInterior: sub === 'cars' && details.leatherInterior === true || undefined,
      roofRack: sub === 'cars' && details.roofRack === true || undefined,
      ...(validYear ? { yearBuilt: String(validYear) } : {}),
      vehicleModelQuantity: positive(details.vehicleModelQuantity),
      listingDepositAmount: isPhoneNumberPrice(details.listingDepositAmount, phoneForms) ? undefined : positive(details.listingDepositAmount),
      // Rental scooters on Bali are automatic.
      vehicleTransmission: pick(details.vehicleTransmission, options.vehicleTransmission) || (sub === 'scooters' ? 'automatic' : undefined),
      vehicleFuelType: pick(details.vehicleFuelType, options.vehicleFuelType),
      vehicleDriverOption: pick(details.vehicleDriverOption, options.vehicleDriverOption),
      sellerType: pick(details.sellerType, options.sellerType),
      freeDeliveryToAddress: details.freeDeliveryToAddress === true || undefined,
      insurance: details.insurance === true || undefined,
      surfRack: details.surfRack === true || undefined,
      childSeat: details.childSeat === true || undefined
    });
    // Transport title: only the vehicle and its year ("Yamaha NMAX 2023").
    if (modelName) listing.title = [brand && !modelName.toLowerCase().startsWith(brand.toLowerCase()) ? brand : '', modelName, validYear].filter(Boolean).join(' ');
  } else if (section === 'investments') {
    listing.investmentAttributes = cleanAttributes(details.attributes, fields, null);
    const propertyName = shortText(details.propertyName, 80);
    if (propertyName) listing.title = propertyName;
  } else if (section === 'afisha') {
    const eventDate = details.eventDate;
    if (typeof eventDate !== 'string' || !DATE_RE.test(eventDate)) return { reason: 'no_event_date' };
    const endDate = typeof details.eventEndDate === 'string' && DATE_RE.test(details.eventEndDate) ? details.eventEndDate : eventDate;
    if (endDate < new Date().toISOString().slice(0, 10)) return { reason: 'event_passed' };
    const attributes: Record<string, unknown> = cleanAttributes(details.attributes, fields, null);
    attributes.afisha_event_date = eventDate;
    if (endDate !== eventDate) attributes.afisha_event_end_date = endDate;
    const venueName = eventVenue || venue?.name;
    if (venueName) attributes.afisha_venue_name = venueName;
    listing.classifiedAttributes = attributes;
    listing.expirationDate = new Date(Date.parse(`${endDate}T00:00:00Z`) + 86_400_000).toISOString();
  } else {
    listing.classifiedAttributes = cleanAttributes(details.attributes, fields, null);
  }
  // Different villas of one agency can get the same unified title: duplicates are compared by the title of the post.
  const title = unifiedTitle(listing, details);
  if (title !== listing.title) {
    listing.sourceTitle = listing.title;
    listing.title = title;
  }
  return { listing: Object.fromEntries(Object.entries(listing).filter(([, value]) => value !== undefined && value !== null)) };
};

// ---------- reposts and duplicates: see duplicates.ts ----------
export { isDuplicateListing, mergeReposts } from './duplicates';
