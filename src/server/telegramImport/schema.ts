// The site's listing fields for the parser sections (market, services, afisha, life, housing, transport,
// investments), built from
// the same config files the site uses, so the import always fills the current subcategories and options.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CLASSIFIED_GENERIC_SPECIAL_FIELDS,
  CLASSIFIED_SPECIAL_CONFIG,
  getClassifiedSpecialTranslations
} from '../../config/classifiedSpecial';
import {
  EVENT_CATEGORY_FIELDS,
  EVENT_COMMON_FIELDS,
  EVENT_REGISTRATION_URL_FIELD,
  EVENT_START_TIME_FIELD,
  getEventSpecialTranslations
} from '../../config/eventSpecial';
import { LIFE_FIELDS, getLifeSpecialTranslations } from '../../config/lifeSpecial';
import { SERVICE_SUBCATEGORIES } from '../../config/serviceSubcategories';
import { MARKET_OTHER_BRANDS } from '../../config/marketOtherCatalog';
import { MARKET_SPORTS_BRANDS } from '../../config/marketSportsCatalog';
import { ELECTRONICS_BRANDS } from '../../config/electronicsCatalog';
import { MARKET_TRANSPORT_BRANDS } from '../../config/transportCatalog';
import { INVESTMENT_SUBTYPES, getInvestmentFields, type InvestmentField } from '../../config/investmentSpecial';
import { MOTORCYCLE_MODEL_GROUPS, MOTORCYCLE_MODEL_OPTIONS } from '../../config/motorcycleCatalog';
import { CAR_BRAND_GROUPS, CAR_MODEL_OPTIONS } from '../../config/carCatalog';
import { SCOOTER_COLOR_OPTIONS, SCOOTER_MODEL_OPTIONS } from '../../utils/scooterFilters';

const APP_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export type SchemaOption = { value: string; label: string };
export type SchemaField = {
  id: string;
  label: string;
  kind: string;
  multiple?: boolean;
  unit?: string;
  productTypes?: string[];
  options?: SchemaOption[];
};
export type AdsSubcategory = {
  id: string;
  group: string;
  label: string;
  productTypes: SchemaOption[];
  fields: SchemaField[];
  brands: string[];
  // Catalog models of each brand (phones, laptops, scooters for sale...), used for the listing title.
  models: Record<string, string[]>;
};
// A vehicle of the site catalog: value is what the transport filters compare (vehicleModel).
export type VehicleModel = { value: string; label: string; brand: string; cc: number[] };
export type SiteSchema = {
  ads: { common: Record<'condition' | 'fulfillment' | 'audience' | 'level', string[]>; subcategories: AdsSubcategory[] };
  services: {
    common: Record<'formats' | 'languages' | 'priceType' | 'availability' | 'providerType', string[]>;
    subcategories: Array<{ id: string; label: string; subcategories: Array<{ id: string; label: string }> }>;
  };
  afisha: { common: SchemaField[]; subcategories: Array<{ id: string; label: string; fields: SchemaField[] }> };
  life: { subcategories: Array<{ id: string; label: string; fields: SchemaField[] }> };
  housing: { subcategories: Array<{ id: string; label: string }>; options: Record<string, string[]> };
  transport: {
    subcategories: Array<{ id: string; label: string }>;
    options: Record<string, string[]>;
    models: Record<string, VehicleModel[]>;
  };
  investments: { subcategories: Array<{ id: string; label: string; fields: SchemaField[] }> };
  districts: string[];
  // Map point for a district: the centre of its outline in area.geojson.
  districtCenters: Record<string, { lat: number; lng: number }>;
  // Outline of a district: [lng, lat] points.
  districtOutlines: Record<string, number[][]>;
};

// Housing and transport rentals: subcategories of the create wizard (create-wizard/defaultMenu.ts) and the
// option values of the Listing fields (types.ts).
const HOUSING_SUBCATEGORIES = [
  { id: 'entire_place', label: 'Villa / House (whole place)' },
  { id: 'private_suite', label: 'Apartment / Suite' },
  { id: 'private_room', label: 'Room' }
];
const HOUSING_OPTIONS: Record<string, string[]> = {
  poolType: ['none', 'shared', 'private', 'infinity'],
  kitchenType: ['basic', 'equipped', 'private_basic', 'private_equipped', 'none'],
  territoryType: ['private', 'shared', 'resort'],
  viewType: ['rice_fields', 'garden', 'pool', 'ocean', 'jungle'],
  cleaningFrequency: ['none', 'once_week', '2_times_week', '3_times_week', 'daily'],
  amenities: ['AC', 'cold_AC', 'smart_tv', 'washing_machine', 'parking', 'workspace', 'spa'],
  extraOptions: ['pets_allowed', 'quiet_location', 'all_bills_included', 'airport_transfer_included', 'airport_transfer_paid', 'breakfast_included', 'breakfast_paid', 'nanny', 'chef'],
  bedTypes: ['queen_size', 'king_size', 'single_1', 'single_2'],
  bathroomType: ['standard', 'modern', 'designer'],
  bathroomOptions: ['tropical_shower', 'bathtub', 'double_sink', 'garden_view', 'hot_water', 'sauna_hammam'],
  wallMaterial: ['wood', 'concrete'],
  // Object type of the create wizard (FeatureObjectType.tsx), per subcategory.
  'housingType.entire_place': ['Privet Villa (must pool)', 'House (no pool)', 'Bungalow (standalone unit)'],
  'housingType.private_suite': ['Apartment Complex (privet unit)'],
  'housingType.private_room': [
    'Guesthouse (privet room, shared property)', 'Home stay (Host on-site)', 'Hotel (privet room)',
    'Bungalow (standalone unit)', 'Villa / House (privet room)', 'Apartment (privet room)'
  ]
};
const TRANSPORT_SUBCATEGORIES = [
  { id: 'scooters', label: 'Scooters' },
  { id: 'motorcycles', label: 'Motorcycles' },
  { id: 'cars', label: 'Cars' }
];
const TRANSPORT_OPTIONS: Record<string, string[]> = {
  vehicleTransmission: ['automatic', 'manual'],
  vehicleFuelType: ['gasoline', 'diesel', 'hybrid', 'electric', 'gas'],
  vehicleDriverOption: ['with_driver', 'without_driver'],
  sellerType: ['private', 'company'],
  vehicleColor: [...SCOOTER_COLOR_OPTIONS],
  vehicleLuggageCapacity: ['2', '4', '6', '8']
};

// Scooters of the rental catalog with their maker and engine size (the catalog lists only model names).
const SCOOTER_SPECS: Record<string, [string, number]> = {
  scoopy: ['Honda', 110], nmax: ['Yamaha', 155], nmax_turbo: ['Yamaha', 155], vario_160: ['Honda', 160],
  vario_125: ['Honda', 125], fazzio: ['Yamaha', 125], beat_110: ['Honda', 110], genio_110: ['Honda', 110],
  grand_filano_125: ['Yamaha', 125], freego_125: ['Yamaha', 125], mio_125: ['Yamaha', 125],
  vespa_sprint_150: ['Vespa', 150], vespa_primavera_150: ['Vespa', 150], xmax: ['Yamaha', 250],
  adv: ['Honda', 160], pcx: ['Honda', 160], aerox_155: ['Yamaha', 155]
};
const groupLabel = (groups: readonly { value: string; label?: string }[], value: string) =>
  groups.find(group => group.value === value)?.label || value;
const VEHICLE_MODELS: Record<string, VehicleModel[]> = {
  scooters: SCOOTER_MODEL_OPTIONS.map(model => ({
    value: model.value,
    label: model.label.replace(/^Vespa /, ''),
    brand: SCOOTER_SPECS[model.value]?.[0] || '',
    cc: SCOOTER_SPECS[model.value] ? [SCOOTER_SPECS[model.value][1]] : []
  })),
  motorcycles: MOTORCYCLE_MODEL_OPTIONS.map(model => ({
    value: model.value,
    label: model.label,
    brand: groupLabel(MOTORCYCLE_MODEL_GROUPS, model.group),
    cc: [...model.engineDisplacementsCc]
  })),
  cars: CAR_MODEL_OPTIONS.map(model => ({
    value: model.value,
    label: model.label,
    brand: groupLabel(CAR_BRAND_GROUPS, model.brand),
    cc: [...model.engineDisplacementsCc]
  }))
};
const INVESTMENT_SUBCATEGORIES = [
  { id: 'villas', label: 'Residential property for sale' },
  { id: 'commercial_real_estate', label: 'Commercial property for sale' },
  { id: 'land', label: 'Land plot for sale or lease' },
  { id: 'business', label: 'Ready business for sale' }
];

const investmentField = (field: InvestmentField): SchemaField => ({
  id: field.id,
  label: field.id.replace(/_/g, ' '),
  kind: field.type === 'multi' ? 'select' : field.type,
  multiple: field.type === 'multi' || undefined,
  unit: field.unitKey?.split('.').pop(),
  options: field.options?.map(option => ({ value: option.value, label: option.value }))
});

type RawField = {
  id: string;
  labelKey: string;
  kind?: string;
  inputType?: string;
  multiple?: boolean;
  unit?: string;
  options?: Array<{ value: string; labelKey: string }>;
  productTypes?: string[];
};

const toField = (field: RawField, labels: Record<string, string>): SchemaField => ({
  id: field.id,
  label: labels[field.labelKey] || field.id,
  kind: field.kind || (field.options?.length ? 'select' : field.inputType || 'text'),
  multiple: field.multiple || undefined,
  unit: field.unit,
  productTypes: field.productTypes?.length ? field.productTypes : undefined,
  options: field.options?.length
    ? field.options.map(option => ({ value: option.value, label: labels[option.labelKey] || option.value }))
    : undefined
});

// menu.ts imports images, so its subcategory lists are read as text instead of imported.
const readMenuBlock = (menuText: string, constName: string) => {
  const start = menuText.indexOf(`export const ${constName}`);
  const body = menuText.slice(start, menuText.indexOf('\n};', start));
  const groups: Record<string, Array<{ id: string; label: string }>> = {};
  let current = '';
  for (const line of body.split('\n')) {
    const group = line.match(/^ {2}([a-z_]+): \[/);
    if (group) {
      current = group[1];
      groups[current] = [];
      continue;
    }
    const item = line.match(/id: '([a-z_]+)', label: (?:'([^']*)'|"([^"]*)")/);
    if (item && current) groups[current].push({ id: item[1], label: item[2] ?? item[3] });
  }
  return groups;
};

const brandNames = (catalog: Record<string, unknown>) => Object.fromEntries(
  Object.entries(catalog).map(([subCategory, brands]) => [
    subCategory,
    Array.isArray(brands) ? brands.map((brand: { name: string }) => brand.name) : Object.keys(brands as object)
  ])
);

const brandModels = (catalog: Record<string, unknown>) => Object.fromEntries(
  Object.entries(catalog).map(([subCategory, brands]) => [
    subCategory,
    Array.isArray(brands)
      ? Object.fromEntries(brands.map((brand: { name: string; models?: readonly string[] }) => [brand.name, [...(brand.models || [])]]))
      : {}
  ])
) as Record<string, Record<string, string[]>>;

let cached: SiteSchema | null = null;

type AreaFeature = { properties: { name: string }; geometry: { coordinates: number[][][] } };

// Centre of a GeoJSON ring ([lng, lat] points): area-weighted centroid, or the mean point for a degenerate ring.
const polygonCenter = (ring: number[][]) => {
  let area = 0;
  let x = 0;
  let y = 0;
  for (let index = 0; index < ring.length - 1; index += 1) {
    const [x0, y0] = ring[index];
    const [x1, y1] = ring[index + 1];
    const cross = x0 * y1 - x1 * y0;
    area += cross;
    x += (x0 + x1) * cross;
    y += (y0 + y1) * cross;
  }
  if (Math.abs(area) < 1e-12) {
    const mean = (axis: number) => ring.reduce((sum, point) => sum + point[axis], 0) / ring.length;
    return { lat: mean(1), lng: mean(0) };
  }
  return { lat: y / (3 * area), lng: x / (3 * area) };
};

export const getSiteSchema = (): SiteSchema => {
  if (cached) return cached;
  const classifiedEn = getClassifiedSpecialTranslations('en');
  const eventEn = getEventSpecialTranslations('en');
  const lifeEn = getLifeSpecialTranslations('en');
  const menuText = readFileSync(path.join(APP_SRC, 'app/menu.ts'), 'utf8');
  const adsL3 = readMenuBlock(menuText, 'ADS_L3_SUBCATEGORIES');
  const l2 = readMenuBlock(menuText, 'SUBCATEGORIES_MAP');
  const brands: Record<string, string[]> = {
    ...brandNames(MARKET_OTHER_BRANDS),
    ...brandNames(MARKET_SPORTS_BRANDS),
    ...brandNames(ELECTRONICS_BRANDS as Record<string, unknown>),
    ...brandNames(MARKET_TRANSPORT_BRANDS as Record<string, unknown>)
  };

  const models: Record<string, Record<string, string[]>> = {
    ...brandModels(MARKET_OTHER_BRANDS),
    ...brandModels(MARKET_SPORTS_BRANDS),
    ...brandModels(ELECTRONICS_BRANDS as Record<string, unknown>),
    ...brandModels(MARKET_TRANSPORT_BRANDS as Record<string, unknown>)
  };

  const areas = JSON.parse(readFileSync(path.resolve(APP_SRC, '../area.geojson'), 'utf8')).features as AreaFeature[];

  cached = {
    ads: {
      common: {
        condition: ['new', 'like_new', 'good', 'fair', 'needs_repair', 'for_parts'],
        fulfillment: ['pickup', 'delivery_available', 'shipping_indonesia'],
        audience: ['men', 'women', 'unisex', 'kids'],
        level: ['beginner', 'intermediate', 'advanced', 'professional']
      },
      subcategories: Object.entries(adsL3).flatMap(([group, items]) => items.map(item => {
        const config = CLASSIFIED_SPECIAL_CONFIG[item.id];
        return {
          id: item.id,
          group,
          label: item.label,
          productTypes: config?.productTypes.map(option => ({ value: option.value, label: classifiedEn[option.labelKey] || option.value })) || [],
          fields: [...(config?.fields || []), ...CLASSIFIED_GENERIC_SPECIAL_FIELDS].map(field => toField(field, classifiedEn)),
          brands: brands[item.id] || [],
          models: models[item.id] || {}
        };
      }))
    },
    services: {
      common: {
        formats: ['provider_place', 'client_visit', 'online', 'specified_place'],
        languages: ['ru', 'en', 'id', 'other'],
        priceType: ['fixed', 'from', 'hourly', 'per_lesson', 'project', 'negotiable'],
        availability: ['appointment', 'today', '24_7'],
        providerType: ['private_specialist', 'team', 'company']
      },
      subcategories: l2.services.map(item => ({
        id: item.id,
        label: item.label,
        subcategories: (SERVICE_SUBCATEGORIES[item.id] || []).map(option => ({ id: option.id, label: option.en }))
      }))
    },
    afisha: {
      common: [EVENT_START_TIME_FIELD, EVENT_REGISTRATION_URL_FIELD, ...EVENT_COMMON_FIELDS]
        .filter(field => field.id !== 'afisha_publication_term')
        .map(field => toField(field, eventEn)),
      subcategories: l2.afisha.map(item => ({
        id: item.id,
        label: item.label,
        fields: (EVENT_CATEGORY_FIELDS[item.id] || []).map(field => toField(field, eventEn))
      }))
    },
    life: {
      subcategories: l2.life.map(item => ({
        id: item.id,
        label: item.label,
        fields: (LIFE_FIELDS[item.id] || []).map(field => toField(field as RawField, lifeEn))
      }))
    },
    housing: { subcategories: HOUSING_SUBCATEGORIES, options: HOUSING_OPTIONS },
    transport: { subcategories: TRANSPORT_SUBCATEGORIES, options: TRANSPORT_OPTIONS, models: VEHICLE_MODELS },
    investments: {
      subcategories: INVESTMENT_SUBCATEGORIES.map(item => ({
        ...item,
        fields: [
          {
            id: 'investment_subtype',
            label: 'property / business type',
            kind: 'select',
            options: (INVESTMENT_SUBTYPES[item.id] || []).map(option => ({ value: option.value, label: option.value }))
          },
          ...getInvestmentFields(item.id).map(investmentField)
        ]
      }))
    },
    districts: areas.map(feature => feature.properties.name),
    districtCenters: Object.fromEntries(areas.map(feature => [feature.properties.name, polygonCenter(feature.geometry.coordinates[0])])),
    districtOutlines: Object.fromEntries(areas.map(feature => [feature.properties.name, feature.geometry.coordinates[0]]))
  };
  return cached;
};
