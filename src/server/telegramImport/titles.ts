// One title format per section, so listings read the same whoever wrote the post:
//   vehicles            Honda PCX 160 2022
//   phones, tablets     Apple iPhone 15 Pro 256 GB 2023
//   computers           Apple MacBook Air M2 16/512 GB 2022
//   other electronics   Sony A7 III 2020
//   sport, clothes      Surfboard Firewire Seaside 5'6"
//   home, kids, other   Desk IKEA MALM
//   housing             the property's name, else "2BR Villa, Canggu"
//   investments         the property's name, else "Land 5 are, Uluwatu"
//   services, events, community: the short title the AI writes by TITLE_RULES
// What the post does not say is left out.
import type { Listing, Pass2 } from './extract';

const MAX_TITLE = 80;

/** Pass 2 instructions for the sections whose title is written by the AI. */
export const TITLE_RULES: Record<string, string> = {
  services: `- cardTitle: the service itself plus one clarification if needed, 2-5 words, in the post's language,
  no adjectives, price, district or person's name (e.g. "Массаж на дому", "Airport transfer", "Маникюр и педикюр")`,
  afisha: `- cardTitle: only the event's own name or what it is, 2-6 words, in the post's language,
  no date, time, price, venue or district (e.g. "Full Moon Party", "Мастер-класс по керамике")`,
  life: `- cardTitle: the point of the post in 3-6 words, in the post's language, no greeting, emoji or price;
  start with what is wanted, offered or happened (e.g. "Ищу бариста в Чангу", "Lost black cat in Ubud")`
};

/** Pass 2 instructions for the parts of a goods title. */
export const ITEM_TITLE_KEYS = `- itemType: what the item is, 1-3 English words without brand (e.g. "Surfboard", "Sneakers", "Dining table");
  for several different items, what they are together (e.g. "Kitchen set")
- itemSize: size as written, in English (e.g. "EU 42", "M", "5'6\\""), else null
- itemProcessor: processor of a computer (e.g. "M2", "Core i7-1260P"), else null
- modelYear: year the item was made or released, only when the post says so (not the year it was bought), else null`;

const DISTRICT_NAMES: Record<string, string> = { jimburan: 'Jimbaran' };
const districtName = (district: unknown) => (typeof district === 'string' && district
  ? DISTRICT_NAMES[district] || district.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
  : '');

const text = (value: unknown) => (typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '');
const amount = (value: unknown) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : 0;
};
const year = (value: unknown) => {
  const number = amount(value);
  return Number.isInteger(number) && number >= 1950 && number <= new Date().getFullYear() + 1 ? String(number) : '';
};

const tidy = (value: string) => {
  const clean = value.replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '').replace(/\s+/g, ' ').replace(/^[\s.,;:!–—-]+|[\s.,;:!–—-]+$/g, '');
  return clean.length <= MAX_TITLE ? clean : clean.slice(0, MAX_TITLE + 1).replace(/\s+\S*$/, '');
};

const compact = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
// Joins the parts, skipping one that the title already has ("iPhone 15 256GB" + "256 GB").
const join = (parts: string[]) => parts.reduce((title, part) => {
  const has = part && (compact(title).includes(compact(part)) && compact(part).length > 1
    || ` ${title.toLowerCase()} `.includes(` ${part.toLowerCase()} `));
  return !part || has ? title : `${title} ${part}`.trim();
}, '');

const brandAndModel = (brand: string, model: string) =>
  (brand && model.toLowerCase().startsWith(brand.toLowerCase()) ? model : [brand, model].filter(Boolean).join(' '));

const storage = (gb: number) => (gb >= 1000 && gb % 1024 === 0 ? `${gb / 1024} TB` : gb >= 1000 && gb % 1000 === 0 ? `${gb / 1000} TB` : `${gb} GB`);

const MEMORY = new Set(['phones', 'tablets', 'computers']);
const ELECTRONICS = new Set([...MEMORY, 'photo_video_gear', 'audio', 'home_appliances', 'electronics_accessories', 'electronics_other']);
const VEHICLES = new Set(['ads_scooters', 'ads_motorcycles', 'ads_cars', 'bicycles', 'water_transport']);
// Goods that are chosen by size.
const SIZED = new Set([
  'mens_clothing', 'womens_clothing', 'shoes', 'fashion_accessories', 'clothes_other', 'kids_clothing',
  'surfing', 'fitness', 'yoga', 'padel', 'tennis', 'swimming', 'martial_arts', 'diving', 'snorkeling', 'cycling', 'football',
  'badminton', 'skateboarding', 'volleyball', 'running', 'trekking_hiking', 'golf'
]);

const goodsTitle = (listing: Listing, details: Pass2) => {
  const sub: string = listing.subCategory;
  const attributes = (listing.classifiedAttributes || {}) as Record<string, unknown>;
  const brand = text(attributes.classified_brand);
  const model = text(attributes.classified_model);
  const name = brandAndModel(brand, model).replace(/(\d)\s*(gb|tb)\b/gi, (_, digit, unit) => `${digit} ${unit.toUpperCase()}`);
  const type = text(details.itemType);

  if (VEHICLES.has(sub) && brand && model) {
    // For vehicles the site shows this field as the year of the vehicle.
    return join([name, year(details.modelYear) || year(attributes.classified_purchase_year)]);
  }
  if (ELECTRONICS.has(sub) && brand && model) {
    const disk = amount(attributes.device_storage_gb);
    const ram = amount(attributes.device_ram_gb);
    const hasMemory = !MEMORY.has(sub) || !disk || new RegExp(`(?<!\\d)${disk}\\s*(?:gb|гб)`, 'i').test(name);
    const memory = hasMemory ? '' : sub === 'computers' && ram && disk < 1000 ? `${ram}/${disk} GB` : storage(disk);
    return join([name, sub === 'computers' ? text(details.itemProcessor) : '', memory, year(details.modelYear)]);
  }
  // Answers saved before itemType was asked keep the title the AI wrote.
  if (!type) return '';
  const feet = amount(attributes.surf_length_feet);
  const size = text(details.itemSize) || (feet ? `${feet}'${amount(attributes.surf_length_inches)}"` : '');
  return join([type.charAt(0).toUpperCase() + type.slice(1), name, SIZED.has(sub) ? size : '']);
};

const HOUSING_TYPES: Record<string, string> = {
  'Privet Villa (must pool)': 'Villa',
  'House (no pool)': 'House',
  'Bungalow (standalone unit)': 'Bungalow',
  'Apartment Complex (privet unit)': 'Apartment',
  'Guesthouse (privet room, shared property)': 'Guesthouse Room',
  'Home stay (Host on-site)': 'Homestay Room',
  'Hotel (privet room)': 'Hotel Room',
  'Villa / House (privet room)': 'Room in Villa',
  'Apartment (privet room)': 'Room in Apartment'
};
const HOUSING_DEFAULTS: Record<string, string> = { entire_place: 'House', private_suite: 'Apartment', private_room: 'Room' };

// "2BR Villa, Canggu". A bare type ("Villa") says nothing: the title of the post is better then.
const objectTitle = (type: string, size: string, district: unknown, sizeFirst = false) => {
  const place = districtName(district);
  if (!type || (!size && !place)) return '';
  const name = (sizeFirst ? [size, type] : [type, size]).filter(Boolean).join(' ');
  return [name, place].filter(Boolean).join(', ');
};
const bedrooms = (value: unknown) => (amount(value) ? `${amount(value)}BR` : '');

const housingTitle = (listing: Listing, details: Pass2) => {
  const name = text(details.propertyName);
  if (name) return name;
  const type = HOUSING_TYPES[listing.housingType] || HOUSING_DEFAULTS[listing.subCategory] || '';
  return objectTitle(type, listing.subCategory === 'private_room' ? '' : bedrooms(listing.bedroomsCount), listing.district, true);
};

const INVESTMENT_TYPES: Record<string, string> = {
  villa: 'Villa', house: 'House', apartments: 'Apartment', townhouse: 'Townhouse', villa_complex: 'Villa Complex',
  reconstruction: 'House for Renovation', hotel_guesthouse: 'Guesthouse', restaurant_cafe: 'Restaurant', shop_showroom: 'Shop',
  office: 'Office', coworking: 'Coworking', salon_spa: 'Spa Salon', warehouse_production: 'Warehouse',
  multipurpose: 'Commercial Space', whole_building: 'Building', managed_villas: 'Managed Villas', bar_club: 'Bar',
  fitness_yoga: 'Fitness Studio', shop: 'Shop', vehicle_rental: 'Vehicle Rental Business', tourism_business: 'Tourism Business',
  production: 'Production Business', online_business: 'Online Business', other_business: 'Business'
};
const INVESTMENT_DEFAULTS: Record<string, string> = { villas: 'Villa', commercial_real_estate: 'Commercial Space', business: 'Business' };

const investmentTitle = (listing: Listing, details: Pass2) => {
  const name = text(details.propertyName);
  if (name) return name;
  const attributes = (listing.investmentAttributes || {}) as Record<string, unknown>;
  const land = amount(attributes.land_area);
  if (listing.subCategory === 'land') {
    return objectTitle('Land', land ? `${Math.round(land) / 100} are` : '', listing.district);
  }
  const type = INVESTMENT_TYPES[text(attributes.investment_subtype)] || INVESTMENT_DEFAULTS[listing.subCategory] || '';
  if (listing.subCategory === 'villas' && bedrooms(attributes.bedrooms)) {
    return objectTitle(type, bedrooms(attributes.bedrooms), listing.district, true);
  }
  const area = amount(attributes.building_area) || amount(attributes.premises_area);
  return objectTitle(type, area ? `${area} m²` : '', listing.district);
};

/** True when the title needs words only the AI can give and its saved answer does not have them. */
export const needsTitleAnswer = (listing: Listing, details: Pass2) => (listing.category === 'ads'
  ? !goodsTitle(listing, details)
  : Boolean(TITLE_RULES[listing.category]) && !text(details.cardTitle));

/** The title of a listing in the format of its section; the listing's own title when the post says too little. */
export const unifiedTitle = (listing: Listing, details: Pass2): string => {
  const title = listing.category === 'ads' ? goodsTitle(listing, details)
    : listing.category === 'housing' ? housingTitle(listing, details)
      : listing.category === 'investments' ? investmentTitle(listing, details)
        : TITLE_RULES[listing.category] ? text(details.cardTitle)
          : ''; // rented vehicles are already titled by brand, model and year
  return tidy(title) || tidy(text(listing.title)) || text(listing.title);
};
