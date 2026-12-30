import React, { useState, useEffect, useRef } from 'react';
import { FilterState, Listing } from '../types';
import { X, Check, ArrowRight, Camera, ChevronLeft, ChevronRight, Home, Package, SlidersHorizontal, Sparkles, Flame, Percent, Snowflake, Monitor, Key, Shield, ShieldCheck, HelpCircle, UsersRound, Wifi, Compass, Waves, Heart } from 'lucide-react';
import Polzunok from './Polzunok';
import DualRangeSlider from './DualRangeSlider';
import { isListingFresh } from '../utils/listingFreshness';
import { isListingVerified } from '../utils/listingVerification';
import { snapRangeValue } from '../utils/range';
import { useI18n } from '../i18nContext';
import { useFavoriteListings } from '../hooks/useFavoriteListings';
import { ADS_L3_SUBCATEGORIES } from '../app/menu';
import {
  CLASSIFIED_CATALOG_SUBCATEGORIES,
  CLASSIFIED_FULFILLMENT_OPTIONS,
  CLASSIFIED_PUBLICATION_PERIOD_OPTIONS,
  listingMatchesClassifiedCondition,
  listingMatchesClassifiedFulfillment,
  listingMatchesClassifiedProductType,
  listingMatchesClassifiedPublicationPeriod,
  listingMatchesClassifiedSpecialAttributes
} from '../utils/classifiedFilters';
import {
  SCOOTER_COLOR_OPTIONS,
  SCOOTER_CONDITION_OPTIONS,
  SCOOTER_MODEL_GROUPS,
  SCOOTER_SELLER_TYPE_OPTIONS,
  ScooterModelGroup,
  getListingSellerType,
  getListingVehicleColor,
  getListingVehicleCondition,
  getListingVehicleModel,
  getScooterModelsForGroup,
  listingHasAbs,
  listingHasInsurance,
  listingHasKeyless,
  listingHasSurfRack,
  listingOffersFreeDeliveryToAddress,
  yearMeetsMinimum
} from '../utils/scooterFilters';
import {
  MOTORCYCLE_MODEL_GROUPS,
  MOTORCYCLE_MODEL_OPTIONS,
  MOTORCYCLE_OTHER_MODEL_PREFIX,
  MOTORCYCLE_TYPE_GROUPS,
  MOTORCYCLE_ENGINE_DISPLACEMENT_MAX,
  MOTORCYCLE_ENGINE_DISPLACEMENT_MIN,
  getMotorcycleModelsForGroup,
  motorcycleEngineMatchesRange,
  type MotorcycleModelGroup,
  type MotorcycleTypeGroup
} from '../config/motorcycleCatalog';
import {
  CAR_BRAND_GROUPS,
  CAR_ENGINE_DISPLACEMENT_MAX,
  CAR_ENGINE_DISPLACEMENT_MIN,
  CAR_MODEL_OPTIONS,
  CAR_TYPE_GROUPS,
  carEngineMatchesRange,
  getCarModelsForGroup,
  type CarBrandGroup,
  type CarTypeGroup
} from '../config/carCatalog';
import { findDistrictByMapPointSync } from '../utils/geo';
import ClassifiedSpecialFilters from './classified/ClassifiedSpecialFilters';
import { ClassifiedConditionFilterSlider } from './classified/ClassifiedConditionSlider';
import { EventSpecialFilters } from './afisha/EventParameters';
import { listingMatchesEventAttributes } from '../utils/eventFilters';
import { listingMatchesServiceFilters } from '../utils/serviceFilters';
import ServiceSubcategoryChoices from './ServiceSubcategoryChoices';
import ServiceLanguageChoices from './ServiceLanguageChoices';
import { getLifeFields, listingMatchesLifeAttributes, normalizeLifeSubCategory } from '../config/lifeSpecial';
import { LifeSpecialFilters } from './life/LifeParameters';
import InvestmentFilters from './investments/InvestmentFilters';
import { listingMatchesInvestmentFilters } from '../utils/investmentFilters';
// @ts-ignore
import riceFieldColorsPopup from '../assets/images/other/misc/rice-field-colors-popup.png';
// @ts-ignore
import scooterConditionSprite from '../assets/images/other/condition-sprites/scooter-condition-sprite.png';
// @ts-ignore
import motorcycleConditionSprite from '../assets/images/other/condition-sprites/motorcycle-condition-sprite.png';
// @ts-ignore
import carConditionSprite from '../assets/images/other/condition-sprites/car-condition-sprite.png';
// @ts-ignore
import driverWithIcon from '../assets/images/other/vehicle-parameters/car/driver-with.png';
// @ts-ignore
import driverWithoutIcon from '../assets/images/other/vehicle-parameters/car/driver-without.png';
// @ts-ignore
import transmissionAutomaticIcon from '../assets/images/other/vehicle-parameters/car/transmission-automatic.png';
// @ts-ignore
import transmissionManualIcon from '../assets/images/other/vehicle-parameters/car/transmission-manual.png';
// @ts-ignore
import fuelGasolineIcon from '../assets/images/other/vehicle-parameters/car/fuel-gasoline.png';
// @ts-ignore
import fuelDieselIcon from '../assets/images/other/vehicle-parameters/car/fuel-diesel.png';
// @ts-ignore
import fuelHybridIcon from '../assets/images/other/vehicle-parameters/car/fuel-hybrid.png';
// @ts-ignore
import fuelElectricIcon from '../assets/images/other/vehicle-parameters/car/fuel-electric.png';
// @ts-ignore
import fuelGasIcon from '../assets/images/other/vehicle-parameters/car/fuel-gas.png';
// @ts-ignore
import luggage2Icon from '../assets/images/other/vehicle-parameters/car/luggage-2.svg';
// @ts-ignore
import luggage4Icon from '../assets/images/other/vehicle-parameters/car/luggage-4.svg';
// @ts-ignore
import luggage6Icon from '../assets/images/other/vehicle-parameters/car/luggage-6.svg';
// @ts-ignore
import luggage8Icon from '../assets/images/other/vehicle-parameters/car/luggage-8.svg';

type FilterImageOptionProps = {
  label: string;
  image: string;
  isActive: boolean;
  onClick: () => void;
  wide?: boolean;
  imageClassName?: string;
};

const FilterImageOption: React.FC<FilterImageOptionProps> = ({ label, image, isActive, onClick, wide = false, imageClassName = '' }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    aria-pressed={isActive}
    className={`group flex appearance-none flex-col items-center gap-1.5 border-0 bg-transparent p-0 text-center transition cursor-pointer select-none ${
      wide ? 'w-[128px]' : 'w-[78px]'
    }`}
  >
    <span className={`relative flex items-center justify-center overflow-hidden rounded-2xl border bg-white p-2 transition ${
      wide ? 'h-[70px] w-[124px]' : 'h-[72px] w-[72px]'
    } ${
      isActive
        ? 'selected border-[#FF7A50] bg-[#FFF8F5] shadow-[0_9px_18px_rgba(255,122,80,0.13)]'
        : 'border-[#E5E7EB] group-hover:border-[#FF7A50]/55'
    }`}>
      <img src={image} alt="" aria-hidden="true" className={`h-full w-full object-contain ${imageClassName}`} />
      {isActive && (
        <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#FF7A50] text-white ring-2 ring-white">
          <Check className="h-3 w-3" strokeWidth={3} />
        </span>
      )}
    </span>
    <span className="w-full text-[10.5px] font-normal leading-tight text-[#1E293B] sm:text-xs">
      {label}
    </span>
  </button>
);

const getVehicleColorSwatch = (color: string) => ({
  black: '#111827',
  white: '#FFFFFF',
  red: '#EF4444',
  blue: '#2563EB',
  gray: '#64748B',
  green: '#16A34A',
  yellow: '#FACC15',
  orange: '#F97316',
  brown: '#92400E',
  exclusive: '#A855F7'
}[color] || '#E5E7EB');

// Stored priceMax that means "no upper limit" (useListingSearch reads it the same way).
const PRICE_UNLIMITED_MAX = 30000000;
const PRICE_SNAP_STEPS = [1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000, 5000000];

// Prices far above the rest (a phone number read as a price, a sale price among rents) would squeeze
// every other listing into the first bar. Above Q3 + 1.5 IQR on a log scale a price counts as an outlier:
// it stays in the last bar and in "no upper limit", but does not set the slider's right end.
const getPriceOutlierCeiling = (prices: number[]) => {
  const logs = prices.filter(price => price > 0).map(price => Math.log10(price)).sort((a, b) => a - b);
  if (logs.length === 0) return Infinity;
  // Too few prices for quartiles: anything over 1000 times the cheapest one is treated as an outlier.
  if (logs.length < 4) return 10 ** (logs[0] + 3);
  const quantile = (q: number) => {
    const position = (logs.length - 1) * q;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    return logs[lower] + (logs[upper] - logs[lower]) * (position - lower);
  };
  const q1 = quantile(0.25);
  const q3 = quantile(0.75);
  const spread = Math.max(q3 - q1, Math.log10(2));
  return 10 ** (q3 + 1.5 * spread);
};

// Fit the price slider to the prices of the listings that are left after the other filters.
const getPriceSliderBounds = (allPrices: number[], fallbackMaxBound: number) => {
  if (allPrices.length === 0) return { minBound: 0, maxBound: fallbackMaxBound, step: 100000, hasPricesAbove: false };
  const outlierCeiling = getPriceOutlierCeiling(allPrices);
  const prices = allPrices.filter(price => price <= outlierCeiling);
  const lowestPrice = prices.reduce((lowest, price) => Math.min(lowest, price), Infinity);
  const highestPrice = prices.reduce((highest, price) => Math.max(highest, price), 0);
  const span = Math.max(highestPrice - lowestPrice, 1);
  const step = [...PRICE_SNAP_STEPS].reverse().find(candidate => span / candidate >= 40) ?? PRICE_SNAP_STEPS[0];
  const minBound = Math.floor(lowestPrice / step) * step;
  const roundedMaxBound = Math.ceil(highestPrice / step) * step;
  const maxBound = roundedMaxBound - minBound < step ? minBound + step : roundedMaxBound;
  return { minBound, maxBound, step, hasPricesAbove: allPrices.some(price => price > maxBound) };
};

const categoryIconFile = (icon: string) => Array.from(icon)
  .map(character => character.codePointAt(0)?.toString(16))
  .filter(codePoint => codePoint && codePoint !== 'fe0f')
  .join('-');

interface HousingFiltersProps {
  listings: Listing[];
  category?: string;
  subCategory: string; // 'entire_place' | 'private_suite' | 'private_room' | string
  selectedSubCategories?: string[];
  onSubCategoryChange?: (subCategoryId: string) => void;
  deliveryPoint?: { x: number; y: number } | null;
  onRequestDeliveryPoint?: () => void;
  filters: FilterState;
  onApplyFilters: (newFilters: FilterState) => void;
  onClose: () => void;
  currencySymbol: string;
  currencyRate: number;
  checkInDate?: string;
  checkOutDate?: string;
  /** Listings left after the search, dates and map area; the price slider is fitted to them. */
  scopeListings?: Listing[];
}

export default function HousingFilters({
  listings,
  category = 'housing',
  subCategory,
  selectedSubCategories = [subCategory],
  onSubCategoryChange,
  deliveryPoint = null,
  onRequestDeliveryPoint,
  filters,
  onApplyFilters,
  onClose,
  currencySymbol,
  currencyRate,
  checkInDate,
  checkOutDate,
  scopeListings
}: HousingFiltersProps) {
  const { tr } = useI18n();
  const { favoriteIds } = useFavoriteListings();
  const isHousingCategory = category === 'housing';
  const adsL3Options = category === 'ads'
    ? Object.values(ADS_L3_SUBCATEGORIES).find(options => options.some(option => option.id === subCategory)) || []
    : [];
  const selectedDayCount = getSelectedDayCount(checkInDate, checkOutDate);
  const subCategoryOrder = ['entire_place', 'private_suite', 'private_room'];
  const activeSubCategories = Array.from(new Set(selectedSubCategories.length > 0 ? selectedSubCategories : category === 'life' && !subCategory ? [] : [subCategory]))
    .sort((a, b) => {
      const aIndex = subCategoryOrder.indexOf(a);
      const bIndex = subCategoryOrder.indexOf(b);
      if (aIndex === -1 && bIndex === -1) return 0;
      if (aIndex === -1) return 1;
      if (bIndex === -1) return -1;
      return aIndex - bIndex;
    });
  const isScootersCategory = category === 'transport' && subCategory === 'scooters';
  const isMotorcyclesCategory = category === 'transport' && subCategory === 'motorcycles';
  const isCarsCategory = category === 'transport' && subCategory === 'cars';
  const isDetailedTransportCategory = isScootersCategory || isMotorcyclesCategory || isCarsCategory;
  const engineDisplacementMin = isCarsCategory ? CAR_ENGINE_DISPLACEMENT_MIN : MOTORCYCLE_ENGINE_DISPLACEMENT_MIN;
  const engineDisplacementMax = isCarsCategory ? CAR_ENGINE_DISPLACEMENT_MAX : MOTORCYCLE_ENGINE_DISPLACEMENT_MAX;
  const usesOtherVehicleDefaults = isCarsCategory
    ? filters.vehicleEngineDisplacementMin === MOTORCYCLE_ENGINE_DISPLACEMENT_MIN && filters.vehicleEngineDisplacementMax === MOTORCYCLE_ENGINE_DISPLACEMENT_MAX
    : filters.vehicleEngineDisplacementMin === CAR_ENGINE_DISPLACEMENT_MIN && filters.vehicleEngineDisplacementMax === CAR_ENGINE_DISPLACEMENT_MAX;
  const clampedEngineDisplacementMin = Math.max(engineDisplacementMin, filters.vehicleEngineDisplacementMin ?? engineDisplacementMin);
  const clampedEngineDisplacementMax = Math.min(engineDisplacementMax, filters.vehicleEngineDisplacementMax ?? engineDisplacementMax);
  const hasValidIncomingEngineRange = clampedEngineDisplacementMin <= clampedEngineDisplacementMax;
  const getItemFilterPrice = (item: Listing) => {
    const dailyPrice = item.hasDropPrice && item.dropPricePerDay ? item.dropPricePerDay : item.pricePerDay;
    return dailyPrice * selectedDayCount;
  };
  const relevantListings = listings.filter(
    item => item.category === category && (activeSubCategories.length === 0 || activeSubCategories.includes(category === 'life' ? normalizeLifeSubCategory(item.subCategory) : item.subCategory))
  );
  const priceScopeBaseListings = (scopeListings ?? listings).filter(
    item => item.category === category && (activeSubCategories.length === 0 || activeSubCategories.includes(category === 'life' ? normalizeLifeSubCategory(item.subCategory) : item.subCategory))
  );
  const maxRelevantPrice = Math.max(...relevantListings.map(getItemFilterPrice), 0);
  const fallbackMaxBound = Math.max(PRICE_UNLIMITED_MAX, selectedDayCount * 1000000, Math.ceil(maxRelevantPrice / 1000000) * 1000000);
  const pricePeriodLabel = selectedDayCount === 1
    ? tr('filters.forOneDay')
    : tr('filters.forSelectedDays', { count: selectedDayCount });
  const normalizedFilters: FilterState = {
    ...filters,
    serviceFilterCategory: subCategory,
    serviceSubcategories: filters.serviceFilterCategory === subCategory ? filters.serviceSubcategories : [],
    serviceLicensedOnly: subCategory === 'health' && filters.serviceFilterCategory === subCategory && filters.serviceLicensedOnly,
    serviceCertifiedOnly: subCategory === 'health' && filters.serviceFilterCategory === subCategory && filters.serviceCertifiedOnly,
    serviceExperienceMin: Math.max(0, Math.min(5, Math.floor(filters.serviceExperienceMin || 0))),
    classifiedCondition: Array.isArray(filters.classifiedCondition) ? filters.classifiedCondition : [],
    classifiedFulfillment: Array.isArray(filters.classifiedFulfillment) ? filters.classifiedFulfillment : [],
    classifiedAudience: Array.isArray(filters.classifiedAudience) ? filters.classifiedAudience : [],
    classifiedLevel: Array.isArray(filters.classifiedLevel) ? filters.classifiedLevel : [],
    classifiedProductType: Array.isArray(filters.classifiedProductType) ? filters.classifiedProductType : [],
    classifiedSpecialSubCategory: filters.classifiedSpecialSubCategory || '',
    classifiedSpecialOptions: filters.classifiedSpecialOptions || {},
    classifiedSpecialNumberRanges: filters.classifiedSpecialNumberRanges || {},
    classifiedSpecialText: filters.classifiedSpecialText || {},
    vehicleEngineDisplacementMin: usesOtherVehicleDefaults
      ? engineDisplacementMin
      : hasValidIncomingEngineRange ? clampedEngineDisplacementMin : engineDisplacementMin,
    vehicleEngineDisplacementMax: usesOtherVehicleDefaults
      ? engineDisplacementMax
      : hasValidIncomingEngineRange ? clampedEngineDisplacementMax : engineDisplacementMax,
    transmission: filters.transmission || [],
    vehicleDriverOption: filters.vehicleDriverOption || [],
    vehicleFuelType: filters.vehicleFuelType || [],
    vehicleLuggageCapacity: filters.vehicleLuggageCapacity || [],
    airbagOnly: Boolean(filters.airbagOnly),
    rearCameraOnly: Boolean(filters.rearCameraOnly),
    parkingSensorsOnly: Boolean(filters.parkingSensorsOnly),
    sunroofOnly: Boolean(filters.sunroofOnly),
    leatherInteriorOnly: Boolean(filters.leatherInteriorOnly),
    childSeatOnly: Boolean(filters.childSeatOnly),
    roofRackOnly: Boolean(filters.roofRackOnly),
    classifiedSpecialDateRanges: filters.classifiedSpecialDateRanges || {},
    investmentSubtypes: filters.investmentSubtypes || [],
    investmentOptions: filters.investmentOptions || {},
    investmentNumberRanges: filters.investmentNumberRanges || {},
    investmentText: filters.investmentText || {},
    investmentPublishedWithin: filters.investmentPublishedWithin || 'all',
    classifiedUrgentOnly: Boolean(filters.classifiedUrgentOnly),
    classifiedPublishedWithin: filters.classifiedPublishedWithin || 'all'
  };
  if (
    isCarsCategory &&
    normalizedFilters.vehicleDriverOption.includes('with_driver') &&
    !normalizedFilters.vehicleDriverOption.includes('without_driver')
  ) {
    normalizedFilters.transmission = [];
  }
  if (category === 'ads' && normalizedFilters.classifiedSpecialSubCategory !== subCategory) {
    normalizedFilters.classifiedProductType = [];
    normalizedFilters.classifiedSpecialOptions = {};
    normalizedFilters.classifiedSpecialNumberRanges = {};
    normalizedFilters.classifiedSpecialText = {};
    normalizedFilters.classifiedSpecialDateRanges = {};
  }

  // Align filters within bounds or fallback to default
  const [localFilters, setLocalFilters] = useState<FilterState>({
    ...normalizedFilters,
    priceMin: Math.max(0, normalizedFilters.priceMin),
    priceMax: normalizedFilters.priceMax,
    distanceToSeaMin: normalizedFilters.distanceToSeaMin !== undefined ? normalizedFilters.distanceToSeaMin : 0,
    areaMin: normalizedFilters.areaMin !== undefined ? normalizedFilters.areaMin : 5
  });

  // The price slider spans only the listings that pass every other filter (the price filter itself is left out).
  const priceScopeListings = priceScopeBaseListings.filter(item => listingMatchesPanelFilters(item));
  const priceScopePrices = priceScopeListings
    .map(getItemFilterPrice)
    .filter(price => Number.isFinite(price) && price >= 0);
  const { minBound, maxBound, step: priceSnapStep, hasPricesAbove } = getPriceSliderBounds(priceScopePrices, fallbackMaxBound);
  const priceMinGap = priceSnapStep;
  // A handle at the slider's edge means "no limit". A chosen value outside the new bounds sits at the edge;
  // a chosen range that no remaining listing falls into is shown, counted and applied as the full range.
  const hasPriceMinLimit = localFilters.priceMin > minBound;
  const hasPriceMaxLimit = localFilters.priceMax !== PRICE_UNLIMITED_MAX && localFilters.priceMax < maxBound;
  const priceSelectionMissesScope = (hasPriceMinLimit && localFilters.priceMin > maxBound)
    || (hasPriceMaxLimit && localFilters.priceMax < minBound);
  const selectedPriceMin = hasPriceMinLimit && !priceSelectionMissesScope ? localFilters.priceMin : minBound;
  const selectedPriceMax = hasPriceMaxLimit && !priceSelectionMissesScope ? localFilters.priceMax : maxBound;
  const toStoredPriceMin = (value: number) => (value <= minBound ? 0 : value);
  const toStoredPriceMax = (value: number) => {
    if (value >= maxBound) return PRICE_UNLIMITED_MAX;
    // Keep a real 30M limit from being read as "no limit".
    return value === PRICE_UNLIMITED_MAX ? value + 1 : value;
  };

  const [activeDrag, setActiveDrag] = useState<'min' | 'max' | null>(null);
  const [showRiceFieldsNotice, setShowRiceFieldsNotice] = useState(false);
  const [activeScooterModelGroup, setActiveScooterModelGroup] = useState<ScooterModelGroup>('all');
  const [activeMotorcycleModelGroup, setActiveMotorcycleModelGroup] = useState<MotorcycleModelGroup>('honda');
  const [activeMotorcycleType, setActiveMotorcycleType] = useState<MotorcycleTypeGroup>('all');
  const [activeCarBrandGroup, setActiveCarBrandGroup] = useState<CarBrandGroup>('toyota');
  const [activeCarType, setActiveCarType] = useState<CarTypeGroup>('all');
  const currentVehicleYear = new Date().getFullYear();
  const trackRef = useRef<HTMLDivElement>(null);
  const priceDragStartValue = useRef<number>(minBound);
  const latestPriceDragValue = useRef<number>(minBound);
  const activeSubCategoryIndex = Math.max(0, activeSubCategories.indexOf(subCategory));
  const hasSubCategorySwitcher = ['housing', 'transport', 'afisha'].includes(category)
    && activeSubCategories.length > 1
    && !!onSubCategoryChange;
  const roomOnlyAmenityOptions = subCategory === 'private_room'
    ? [
      { value: 'room_fridge', label: 'In-room fridge', icon: '🧊', type: 'amenity' },
      { value: 'water_cooler', label: 'Water cooler', icon: '💧', type: 'amenity' }
    ]
    : [];
  const translateOption = (option: { value: string; label: string }) => {
    const fieldKeys = [
      'housingType',
      'interiorStyle',
      'densityType',
      'territoryType',
      'bedTypes',
      'kitchenType',
      'poolType',
      'viewType',
      'bathroomOptions',
      'amenities',
      'cleanlinessTags',
      'cleaningFrequency',
      'extraOptions'
    ];
    for (const fieldKey of fieldKeys) {
      const key = `details.option.${fieldKey}.${option.value}`;
      const translated = tr(key);
      if (translated !== key) return translated;
    }
    return option.label;
  };

  const renderSliderScaleLabels = (labels: React.ReactNode[]) => (
    <div className="relative mt-1.5 px-0.5 h-4 text-[10.5px] text-[#1E293B] font-semibold">
      {labels.map((label, index) => (
        <span
          key={index}
          className="absolute top-0 whitespace-nowrap"
          style={{
            left: `${(index / Math.max(labels.length - 1, 1)) * 100}%`,
            transform:
              index === 0
                ? 'translateX(0)'
                : index === labels.length - 1
                  ? 'translateX(-100%)'
                  : 'translateX(-50%)'
          }}
        >
          {label}
        </span>
      ))}
    </div>
  );

  const sectionCardClass = 'pl p-5 rounded-3xl space-y-4';
  const transportSectionCardClass = `${sectionCardClass} mt-5 first:mt-0`;
  const transportSectionClass = 'space-y-3 mt-5 first:mt-0';
  const housingSectionCardClass = `${sectionCardClass} mt-5 first:mt-0`;
  const housingSectionClass = 'space-y-3 mt-5 first:mt-0';
  const sectionTitleClass = 'text-xs font-semibold font-sans text-[#1E293B] tracking-wider block';
  const quickStatusTileClasses = {
    approved: {
      active: 'selected bg-emerald-500 border-emerald-500 text-white font-extrabold shadow-[0_10px_22px_rgba(16,185,129,0.24)] scale-102',
      inactive: 'bg-emerald-50 border-emerald-200 text-emerald-900 hover:border-emerald-300 hover:bg-emerald-100/80'
    },
    newOnly: {
      active: 'selected bg-sky-500 border-sky-500 text-white font-extrabold shadow-[0_10px_22px_rgba(14,165,233,0.24)] scale-102',
      inactive: 'bg-sky-50 border-sky-200 text-sky-900 hover:border-sky-300 hover:bg-sky-100/80'
    },
    favorites: {
      active: 'selected bg-rose-500 border-rose-500 text-white font-extrabold shadow-[0_10px_22px_rgba(244,63,94,0.24)] scale-102',
      inactive: 'bg-rose-50 border-rose-200 text-rose-900 hover:border-rose-300 hover:bg-rose-100/80'
    }
  };
  const hasPrivateKitchen =
    localFilters.kitchenType.includes('private_basic') || localFilters.kitchenType.includes('private_equipped');
  const baseKitchenType = localFilters.kitchenType.includes('equipped') || localFilters.kitchenType.includes('private_equipped')
    ? 'equipped'
    : localFilters.kitchenType.includes('basic') || localFilters.kitchenType.includes('private_basic')
      ? 'basic'
      : '';
  const kitchenLabel = hasPrivateKitchen
    ? localFilters.kitchenType.includes('private_equipped')
      ? tr('details.option.kitchenType.private_equipped')
      : tr('details.option.kitchenType.private_basic')
    : localFilters.kitchenType.includes('equipped')
      ? tr('details.option.kitchenType.equipped')
      : localFilters.kitchenType.includes('basic')
        ? tr('details.option.kitchenType.basic')
        : tr('filters.kitchen.any');
  const infinityPoolLabel = tr('details.option.poolType.infinity');

  const switchSubCategory = (direction: -1 | 1) => {
    if (!hasSubCategorySwitcher) return;
    const nextIndex = (activeSubCategoryIndex + direction + activeSubCategories.length) % activeSubCategories.length;
    onSubCategoryChange?.(activeSubCategories[nextIndex]);
  };

  const handleApply = () => {
    onApplyFilters(hasPriceFilter
      ? {
        ...localFilters,
        priceMin: toStoredPriceMin(selectedPriceMin),
        priceMax: toStoredPriceMax(selectedPriceMax)
      }
      : localFilters);
    onClose();
  };

  const handleReset = () => {
    const defaultFilters: FilterState = {
      priceMin: 0,
      priceMax: PRICE_UNLIMITED_MAX,
      distanceToSeaMin: 0,
      distanceToSeaMax: 40,
      interiorStyle: [],
      isNewOnly: false,
      isApprovedOnly: false,
      hasDropPriceOnly: false,
      favoritesOnly: false,
      housingType: [],
      roomsMin: 1,
      roomsMax: 9,
      areaMin: 5,
      wallMaterial: [],
      territoryType: [],
      densityType: [],
      cleanlinessTags: [],
      bedType: [],
      kitchenType: [],
      poolType: [],
      internetSpeedMin: 0,
      bathroomType: [],
      bathroomOptions: [],
      amenities: [],
      cleaningFrequency: [],
      viewType: [],
      extraOptions: [],
      engineSize: [],
      vehicleEngineDisplacementMin: engineDisplacementMin,
      vehicleEngineDisplacementMax: engineDisplacementMax,
      transmission: [],
      vehicleDriverOption: [],
      vehicleFuelType: [],
      vehicleLuggageCapacity: [],
      vehicleBrand: [],
      vehicleModel: [],
      vehicleColor: [],
      vehicleYear: [],
      vehicleYearMin: 0,
      vehicleCondition: [],
      sellerType: [],
      keylessOnly: false,
      absOnly: false,
      airbagOnly: false,
      rearCameraOnly: false,
      parkingSensorsOnly: false,
      sunroofOnly: false,
      leatherInteriorOnly: false,
      childSeatOnly: false,
      roofRackOnly: false,
      surfRackOnly: false,
      insuranceOnly: false,
      freeDeliveryToAddressOnly: false,
      freeDeliveryToDistrictOnly: false,
      classifiedCondition: [],
      classifiedFulfillment: [],
      classifiedAudience: [],
      classifiedLevel: [],
      classifiedProductType: [],
      classifiedSpecialSubCategory: '',
      classifiedSpecialOptions: {},
      classifiedSpecialNumberRanges: {},
      classifiedSpecialText: {},
      classifiedSpecialDateRanges: {},
      classifiedUrgentOnly: false,
      classifiedPublishedWithin: 'all',
      investmentSubtypes: [],
      investmentOptions: {},
      investmentNumberRanges: {},
      investmentText: {},
      investmentPublishedWithin: 'all'
    };
    setLocalFilters(defaultFilters);
  };

  const toggleArrayFilter = (key: keyof FilterState, value: string) => {
    const list = localFilters[key] as string[];
    if (list.includes(value)) {
      setLocalFilters({
        ...localFilters,
        [key]: list.filter(v => v !== value)
      });
    } else {
      setLocalFilters({
        ...localFilters,
        [key]: [...list, value]
      });
    }
  };

  const toggleViewTypeFilter = (value: string) => {
    if (value === 'rice_fields' && !localFilters.viewType.includes(value)) {
      setShowRiceFieldsNotice(true);
    }
    toggleArrayFilter('viewType', value);
  };

  // 2. Compute Histogram Distribution statistics
  const numBins = 24;
  const binWidth = (maxBound - minBound) / numBins;
  
  const histogramBins = Array.from({ length: numBins }, (_, i) => {
    const startPrice = minBound + i * binWidth;
    const endPrice = startPrice + binWidth;
    const isLastBin = i === numBins - 1;
    const count = priceScopeListings.filter(item => {
      const price = getItemFilterPrice(item);
      // The last bar also holds the outliers above the slider's right end.
      return price >= startPrice && (price < endPrice || isLastBin);
    }).length;

    return {
      startPrice,
      endPrice,
      count
    };
  });

  const maxBinCount = Math.max(...histogramBins.map(b => b.count), 1);

  // 3. Coordinate dragging
  useEffect(() => {
    if (!activeDrag) return;

    const handlePointerMove = (e: PointerEvent) => {
      if (!trackRef.current) return;
      const rect = trackRef.current.getBoundingClientRect();
      const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const rawPrice = minBound + fraction * (maxBound - minBound);

      if (activeDrag === 'min') {
        const nextMin = Math.min(rawPrice, selectedPriceMax - priceMinGap);
        const constrainedMin = Math.max(minBound, nextMin);
        latestPriceDragValue.current = constrainedMin;
        setLocalFilters(prev => ({
          ...prev,
          priceMin: toStoredPriceMin(constrainedMin),
          priceMax: toStoredPriceMax(selectedPriceMax)
        }));
      } else if (activeDrag === 'max') {
        const nextMax = Math.max(rawPrice, selectedPriceMin + priceMinGap);
        const constrainedMax = Math.min(maxBound, nextMax);
        latestPriceDragValue.current = constrainedMax;
        setLocalFilters(prev => ({
          ...prev,
          priceMin: toStoredPriceMin(selectedPriceMin),
          priceMax: toStoredPriceMax(constrainedMax)
        }));
      }
    };

    const handlePointerUp = () => {
      const snappedValue = snapRangeValue(
        latestPriceDragValue.current,
        priceDragStartValue.current,
        minBound,
        maxBound,
        priceSnapStep
      );

      setLocalFilters(prev => ({
        ...prev,
        ...(activeDrag === 'min'
          ? { priceMin: toStoredPriceMin(Math.max(minBound, Math.min(snappedValue, selectedPriceMax - priceMinGap))) }
          : { priceMax: toStoredPriceMax(Math.min(maxBound, Math.max(snappedValue, selectedPriceMin + priceMinGap))) })
      }));
      setActiveDrag(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [activeDrag, selectedPriceMin, selectedPriceMax, maxBound, minBound, priceMinGap, priceSnapStep]);

  const handleTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const fraction = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const rawPrice = minBound + fraction * (maxBound - minBound);
    
    const distMin = Math.abs(rawPrice - selectedPriceMin);
    const distMax = Math.abs(rawPrice - selectedPriceMax);
    
    if (distMin < distMax) {
      const nextMin = Math.max(minBound, Math.min(rawPrice, selectedPriceMax - priceMinGap));
      priceDragStartValue.current = selectedPriceMin;
      latestPriceDragValue.current = nextMin;
      setLocalFilters(prev => ({
        ...prev,
        priceMin: toStoredPriceMin(nextMin),
        priceMax: toStoredPriceMax(selectedPriceMax)
      }));
      setActiveDrag('min');
    } else {
      const nextMax = Math.min(maxBound, Math.max(rawPrice, selectedPriceMin + priceMinGap));
      priceDragStartValue.current = selectedPriceMax;
      latestPriceDragValue.current = nextMax;
      setLocalFilters(prev => ({
        ...prev,
        priceMin: toStoredPriceMin(selectedPriceMin),
        priceMax: toStoredPriceMax(nextMax)
      }));
      setActiveDrag('max');
    }
  };

  // Convert and format IDR to friendly display based on currency settings
  // orMore adds "+" for the slider's right end when some listings cost more than it.
  const formatPriceWithMillionLabel = (idrValue: number, orMore = false) => {
    const converted = Math.round(idrValue * currencyRate);
    const plus = orMore ? '+' : '';
    if (currencyRate === 1) {
      const million = idrValue / 1000000;
      const decimals = million < 0.1 ? 3 : million < 1 ? 2 : 1;
      return `${parseFloat(million.toFixed(decimals))}${plus} ${tr('filters.millionRp')}`;
    } else {
      return `${converted.toLocaleString()}${plus} ${currencySymbol}`;
    }
  };
  const isPriceMaxAtEdge = selectedPriceMax >= maxBound;

  // 4. Calculate real-time matching listings count
  const hasPriceFilter = category !== 'life' || subCategory === 'life_jobs';
  const matchingCount = priceScopeListings.filter(item => {
    if (!hasPriceFilter) return true;
    const price = getItemFilterPrice(item);
    return price >= selectedPriceMin && (isPriceMaxAtEdge || price <= selectedPriceMax);
  }).length;

  // Every panel filter except price. A function declaration, so the price slider above can use it.
  function listingMatchesPanelFilters(item: Listing) {
      if (category === 'transport' && ['scooters', 'motorcycles', 'cars'].includes(item.subCategory)) {
        const listingVehicleModel = getListingVehicleModel(item) || '';
        const matchesSelectedVehicleModel = localFilters.vehicleModel.includes(listingVehicleModel)
          || (item.subCategory === 'motorcycles'
            && localFilters.vehicleModel.includes('motorcycle_other')
            && listingVehicleModel.startsWith(MOTORCYCLE_OTHER_MODEL_PREFIX));
        if (localFilters.vehicleModel.length > 0 && !matchesSelectedVehicleModel) return false;
        if (item.subCategory === 'motorcycles' && !motorcycleEngineMatchesRange(
          item.vehicleModel || '',
          item.vehicleEngineDisplacementCc,
          localFilters.vehicleEngineDisplacementMin,
          localFilters.vehicleEngineDisplacementMax
        )) return false;
        if (item.subCategory === 'cars' && !carEngineMatchesRange(
          item.vehicleEngineDisplacementCc,
          localFilters.vehicleEngineDisplacementMin,
          localFilters.vehicleEngineDisplacementMax
        )) return false;
        if (localFilters.vehicleColor.length > 0 && !localFilters.vehicleColor.includes(getListingVehicleColor(item) || '')) return false;
        if (!yearMeetsMinimum(item.yearBuilt, localFilters.vehicleYearMin || 0)) return false;
        if (localFilters.vehicleCondition.length > 0 && !localFilters.vehicleCondition.includes(getListingVehicleCondition(item) || '')) return false;
        if (item.subCategory === 'cars') {
          if (localFilters.vehicleDriverOption.length > 0 && !localFilters.vehicleDriverOption.includes(item.vehicleDriverOption || '')) return false;
          if (localFilters.transmission.length > 0 && !localFilters.transmission.includes(item.vehicleTransmission || '')) return false;
          if (localFilters.vehicleFuelType.length > 0 && !localFilters.vehicleFuelType.includes(item.vehicleFuelType || '')) return false;
          if (localFilters.vehicleLuggageCapacity.length > 0 && !localFilters.vehicleLuggageCapacity.includes(item.vehicleLuggageCapacity || 0)) return false;
          if (localFilters.airbagOnly && !item.airbag) return false;
          if (localFilters.rearCameraOnly && !item.rearCamera) return false;
          if (localFilters.parkingSensorsOnly && !item.parkingSensors) return false;
          if (localFilters.sunroofOnly && !item.sunroof) return false;
          if (localFilters.leatherInteriorOnly && !item.leatherInterior) return false;
          if (localFilters.childSeatOnly && !item.childSeat) return false;
          if (localFilters.roofRackOnly && !item.roofRack) return false;
        }
        if (localFilters.sellerType.length > 0 && !localFilters.sellerType.includes(getListingSellerType(item))) return false;
        if (localFilters.keylessOnly && !listingHasKeyless(item)) return false;
        if (localFilters.absOnly && !listingHasAbs(item)) return false;
        if (localFilters.surfRackOnly && !listingHasSurfRack(item)) return false;
        if (localFilters.insuranceOnly && !listingHasInsurance(item)) return false;
        if (localFilters.freeDeliveryToAddressOnly && deliveryPoint && !listingOffersFreeDeliveryToAddress(item, findDistrictByMapPointSync(deliveryPoint) || undefined)) return false;
      }

      if (category === 'ads') {
        if (!listingMatchesClassifiedCondition(item, localFilters.classifiedCondition)) return false;
        if (!listingMatchesClassifiedFulfillment(item, localFilters.classifiedFulfillment)) return false;
        if (localFilters.classifiedSpecialSubCategory === item.subCategory) {
          if (!listingMatchesClassifiedProductType(item, localFilters.classifiedProductType)) return false;
          if (!listingMatchesClassifiedSpecialAttributes(
            item,
            localFilters.classifiedSpecialOptions,
            localFilters.classifiedSpecialNumberRanges,
            localFilters.classifiedSpecialText,
            localFilters.classifiedSpecialDateRanges,
            CLASSIFIED_CATALOG_SUBCATEGORIES.has(item.subCategory)
          )) return false;
        }
        if (!listingMatchesClassifiedPublicationPeriod(item, localFilters.classifiedPublishedWithin)) return false;
      }

      if (category === 'services' && !listingMatchesServiceFilters(item, localFilters, subCategory)) return false;

      if (category === 'investments' && !listingMatchesInvestmentFilters(item, localFilters)) return false;

      if (category === 'afisha') {
        if (!listingMatchesEventAttributes(
          item,
          localFilters.classifiedSpecialOptions,
          subCategory,
          localFilters.classifiedSpecialText
        )) return false;
      }

      if (category === 'life' && subCategory && !listingMatchesLifeAttributes(
        item,
        localFilters.classifiedSpecialOptions,
        subCategory,
        localFilters.classifiedSpecialText
      )) return false;

      if (isHousingCategory && item.distanceToSeaMinutes !== undefined) {
        if (item.distanceToSeaMinutes < (localFilters.distanceToSeaMin || 0) || item.distanceToSeaMinutes > localFilters.distanceToSeaMax) {
          return false;
        }
      }

      // New/Renovated building within 2 years check
      if (localFilters.isNewOnly) {
        if (!isListingFresh(item)) return false;
      }

      if (localFilters.favoritesOnly && !favoriteIds.has(item.id)) return false;

      if (isHousingCategory && localFilters.cleanlinessTags.length > 0) {
        const matchesAllTags = localFilters.cleanlinessTags.every(tag => {
          if (tag === 'Approved') return isListingVerified(item);
          const revTags = item.reviews ? item.reviews.flatMap(r => r.cleanlinessLabels || []) : [];
          return revTags.includes(tag);
        });
        if (!matchesAllTags) return false;
      }

      // Super tags / fast check
      if (localFilters.isApprovedOnly && !isListingVerified(item)) return false;
      if (isHousingCategory && localFilters.hasDropPriceOnly && !item.hasDropPrice) return false;

      // Type
      if (isHousingCategory && localFilters.housingType.length > 0 && item.housingType) {
        const housingTypeAliases: Record<string, string[]> = {
          'Privet Villa (must pool)': ['Privet Villa (must pool)', 'Villa'],
          'House (no pool)': ['House (no pool)', 'House'],
          'Bungalow (standalone unit)': ['Bungalow (standalone unit)', 'Bungalow'],
          'Apartment Complex (privet unit)': ['Apartment Complex (privet unit)', 'Apartment'],
          'Guesthouse (privet room, shared property)': ['Guesthouse (privet room, shared property)', 'Guesthouse'],
          'Home stay (Host on-site)': ['Home stay (Host on-site)', 'homestay'],
          'Hotel (privet room)': ['Hotel (privet room)', 'Hotel'],
          'Villa / House (privet room)': ['Villa / House (privet room)', 'Villa', 'House'],
          'Apartment (privet room)': ['Apartment (privet room)', 'Apartment', 'Apartment Complex (privet unit)']
        };
        const hasMatchingHousingType = localFilters.housingType.some(type => {
          const acceptedValues = housingTypeAliases[type] || [type];
          return acceptedValues.includes(item.housingType || '');
        });
        if (!hasMatchingHousingType) return false;
      }
      
      // Territory
      if (isHousingCategory && localFilters.territoryType.length > 0 && item.territoryType && !localFilters.territoryType.includes(item.territoryType)) return false;

      // Density
      if (isHousingCategory && localFilters.densityType.length > 0) {
        const itemDensity = item.densityType || (item.roomsTotal ? (item.roomsTotal <= 4 ? 'cozy' : item.roomsTotal <= 10 ? 'medium' : 'large') : 'cozy');
        if (!localFilters.densityType.includes(itemDensity)) return false;
      }

      // Interior style
      if (isHousingCategory && localFilters.interiorStyle.length > 0 && !localFilters.interiorStyle.includes(item.interiorStyle)) return false;

      // Wall materials
      if (isHousingCategory && localFilters.wallMaterial.length > 0 && item.wallMaterial && !localFilters.wallMaterial.includes(item.wallMaterial)) return false;

      // Bed Type
      if (isHousingCategory && localFilters.bedType.length > 0 && item.bedType && !localFilters.bedType.includes(item.bedType)) return false;

      // Kitchen Type
      if (isHousingCategory && localFilters.kitchenType.length > 0 && item.kitchenType && !localFilters.kitchenType.includes(item.kitchenType)) return false;

      // Pool Type
      if (isHousingCategory && localFilters.poolType.length > 0) {
        if (!item.poolType || item.poolType === 'none') return false;
        
        if (localFilters.poolType.includes('infinity')) {
          if (item.poolType !== 'infinity') return false;
        }
        
        if (localFilters.poolType.includes('shared')) {
          const isShared = item.poolType === 'shared' || (item.poolType === 'infinity' && item.territoryType === 'shared');
          if (!isShared) return false;
        }
        
        if (localFilters.poolType.includes('private')) {
          const isPrivate = item.poolType === 'private' || (item.poolType === 'infinity' && item.territoryType === 'private');
          if (!isPrivate) return false;
        }
      }

      // Internet Minimum Speed
      if (isHousingCategory && localFilters.internetSpeedMin > 0 && (item.internetSpeed === undefined || item.internetSpeed < localFilters.internetSpeedMin)) return false;

      // Bathroom Type & Options
      if (isHousingCategory && localFilters.bathroomType.length > 0 && item.bathroomType && !localFilters.bathroomType.includes(item.bathroomType)) return false;
      if (isHousingCategory && localFilters.bathroomOptions.length > 0) {
        const hasAllBathOpts = localFilters.bathroomOptions.every(opt => item.bathroomOptions && item.bathroomOptions.includes(opt));
        if (!hasAllBathOpts) return false;
      }

      // Room quantity or Area quantity check
      if (isHousingCategory && (item.subCategory === 'private_suite' || item.subCategory === 'private_room')) {
        const areaMinFilter = localFilters.areaMin !== undefined ? localFilters.areaMin : 5;
        const itemArea = item.area !== undefined ? item.area : (item.roomsTotal ? item.roomsTotal * 12 : 25);
        if (itemArea < areaMinFilter) return false;
      } else if (isHousingCategory) {
        if (item.roomsTotal !== undefined) {
          if (item.roomsTotal < localFilters.roomsMin || item.roomsTotal > localFilters.roomsMax) return false;
        }
      }

      // Cleaning frequency
      if (isHousingCategory && localFilters.cleaningFrequency.length > 0 && item.cleaningFrequency && !localFilters.cleaningFrequency.includes(item.cleaningFrequency)) return false;

      // Amenities
      if (isHousingCategory && localFilters.amenities.length > 0) {
        const hasAll = localFilters.amenities.every(amen => item.amenities && item.amenities.includes(amen));
        if (!hasAll) return false;
      }

      // Extra options
      if (isHousingCategory && localFilters.extraOptions.length > 0) {
        const extraOptionAliases: Record<string, string[]> = {
          airport_transfer_included: ['airport_transfer_included', 'transfer_included'],
          airport_transfer_paid: ['airport_transfer_paid', 'airport_transfer'],
          transfer_included: ['airport_transfer_included', 'transfer_included'],
          airport_transfer: ['airport_transfer_paid', 'airport_transfer']
        };
        const hasAll = localFilters.extraOptions.every(opt => {
          const acceptedValues = extraOptionAliases[opt] || [opt];
          return acceptedValues.some(value => item.extraOptions && item.extraOptions.includes(value));
        });
        if (!hasAll) return false;
      }

      // View Type
      if (isHousingCategory && localFilters.viewType.length > 0 && item.viewType && !localFilters.viewType.includes(item.viewType)) return false;

      return true;
  }

  // Handle percentages for style layouts
  const minPct = ((selectedPriceMin - minBound) / (maxBound - minBound)) * 100;
  const maxPct = ((selectedPriceMax - minBound) / (maxBound - minBound)) * 100;
  const headerTitle = isHousingCategory
    ? subCategory === 'entire_place'
      ? tr('filters.subEntirePlace')
      : subCategory === 'private_suite'
        ? tr('filters.subPrivateSuite')
        : tr('filters.subPrivateRoom')
    : tr(`category.${category}.label`);
  const visibleScooterModels = getScooterModelsForGroup(activeScooterModelGroup);
  const availableMotorcycleModelGroups = activeMotorcycleType === 'all'
    ? MOTORCYCLE_MODEL_GROUPS
    : MOTORCYCLE_MODEL_GROUPS.filter(group =>
        group.value === 'all' || MOTORCYCLE_MODEL_OPTIONS.some(model =>
          model.group === group.value && (model.types as readonly string[]).includes(activeMotorcycleType)
        )
      );
  const visibleMotorcycleModelGroups = [...availableMotorcycleModelGroups].sort((a, b) => {
    if (a.value === 'honda') return -1;
    if (b.value === 'honda') return 1;
    if (a.value === 'all') return 1;
    if (b.value === 'all') return -1;
    return 0;
  });
  const visibleMotorcycleModels = getMotorcycleModelsForGroup(activeMotorcycleModelGroup, activeMotorcycleType);
  const availableCarBrandGroups = activeCarType === 'all'
    ? CAR_BRAND_GROUPS
    : CAR_BRAND_GROUPS.filter(group =>
        group.value === 'all' || CAR_MODEL_OPTIONS.some(model =>
          model.brand === group.value && (model.types as readonly string[]).includes(activeCarType)
        )
      );
  const visibleCarBrandGroups = [...availableCarBrandGroups].sort((a, b) => {
    if (a.value === 'toyota') return -1;
    if (b.value === 'toyota') return 1;
    if (a.value === 'all') return 1;
    if (b.value === 'all') return -1;
    return 0;
  });
  const visibleCarModels = getCarModelsForGroup(activeCarBrandGroup, activeCarType);
  const vehicleYearSliderValue = localFilters.vehicleYearMin > 0
    ? Math.min(Math.max(currentVehicleYear - localFilters.vehicleYearMin, 0), 7)
    : 8;
  const vehicleYearLabel = localFilters.vehicleYearMin > 0
    ? `${localFilters.vehicleYearMin}+`
    : tr('filters.transport.year.any');
  const isWithoutDriverSelected = localFilters.vehicleDriverOption.includes('without_driver');
  const deliveryAddressLabel = deliveryPoint
    ? tr('filters.transport.delivery.addressSelected')
    : tr('filters.transport.delivery.chooseAddressInline');
  const handleFreeDeliveryToggle = () => {
    const isEnabling = !localFilters.freeDeliveryToAddressOnly;
    const nextFilters = {
      ...localFilters,
      freeDeliveryToAddressOnly: isEnabling
    };
    setLocalFilters(nextFilters);

    if (isEnabling) {
      onRequestDeliveryPoint?.();
    }
  };
  return (
    <div 
      className="fixed inset-0 bg-[#1E293B]/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 z-[500] animate-fade-in" 
      id="filter-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div 
        className="pu w-full max-w-xl max-h-[88vh] flex flex-col shadow-[0_24px_60px_-15px_rgba(28,37,33,0.3)] relative rounded-[32px] border border-[#E5E7EB] overflow-hidden transition-all duration-300 transform scale-100"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* HEADER SECTION */}
        <div className={`pu-header px-6 ${hasSubCategorySwitcher ? 'pt-5 pb-8' : 'py-5'} border-b border-[#F4F7F6] flex items-center justify-between bg-white relative z-10`}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-[#2F7D69]/10 flex items-center justify-center text-[#FF7A50]">
              <SlidersHorizontal className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-sans text-lg font-bold text-[#1E293B] leading-tight">
                {headerTitle}
              </h2>
              {hasSubCategorySwitcher && (
                <div className="absolute left-[88px] bottom-2 flex items-center gap-0.5 rounded-full bg-[#F4F7F6] p-0.5 w-fit">
                  <button
                    type="button"
                    onClick={() => switchSubCategory(-1)}
                    className="w-5 h-5 rounded-full bg-white text-[#1E293B] hover:text-[#FF7A50] shadow-2xs flex items-center justify-center transition active:scale-90 cursor-pointer"
                  >
                    <ChevronLeft className="w-3 h-3" />
                  </button>
                  <span className="min-w-[22px] text-center text-[9px] font-bold text-gray-400 font-mono">
                    {activeSubCategoryIndex + 1}/{activeSubCategories.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => switchSubCategory(1)}
                    className="w-5 h-5 rounded-full bg-white text-[#1E293B] hover:text-[#FF7A50] shadow-2xs flex items-center justify-center transition active:scale-90 cursor-pointer"
                  >
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 flex items-center justify-center rounded-full bg-gray-50 hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition active:scale-90 cursor-pointer"
            id="close-filter"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="pu-body flex-1 overflow-y-auto p-6 space-y-8 select-none bg-[#F4F7F6]">
          
          {/* QUICK PREMIUM TAGS */}
          <div className="space-y-3">
            <span className={sectionTitleClass}>⚡ {tr('filters.quickStatus')}</span>
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">

              {/* Checked card 1: Approved */}
              <button
                type="button"
                onClick={() => setLocalFilters({ ...localFilters, isApprovedOnly: !localFilters.isApprovedOnly })}
                className={`pl pl-interactive quick-status-tile quick-status-tile--approved p-3 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer select-none relative overflow-hidden h-[105px] ${
                  localFilters.isApprovedOnly 
                    ? quickStatusTileClasses.approved.active 
                    : quickStatusTileClasses.approved.inactive
                }`}
              >
                {localFilters.isApprovedOnly && (
                  <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-white/20 text-white ring-1 ring-white/30 flex items-center justify-center z-10 animate-scale-up">
                    <ShieldCheck className="w-2.5 h-2.5 text-white shrink-0" />
                  </span>
                )}
                <span className="text-2xl leading-none">✨</span>
                <span className={`text-xs font-semibold mt-1 transition-colors ${localFilters.isApprovedOnly ? 'text-white' : 'text-emerald-900'}`}>{tr('filters.approvedOnly')}</span>
              </button>



              {/* Checked card 3: New only */}
              <button
                type="button"
                onClick={() => setLocalFilters({ ...localFilters, isNewOnly: !localFilters.isNewOnly })}
                className={`pl pl-interactive quick-status-tile quick-status-tile--new p-3 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer select-none relative overflow-hidden h-[105px] ${
                  localFilters.isNewOnly
                    ? quickStatusTileClasses.newOnly.active
                    : quickStatusTileClasses.newOnly.inactive
                }`}
              >
                {localFilters.isNewOnly && (
                  <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-white/20 text-white ring-1 ring-white/30 flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                )}
                <span className="text-2xl leading-none">🧭</span>
                <span className={`text-xs font-semibold mt-1 transition-colors ${localFilters.isNewOnly ? 'text-white' : 'text-sky-900'}`}>{tr('filters.newOnly')}</span>
              </button>

              {/* Checked card 4: Favorites only */}
              <button
                type="button"
                onClick={() => setLocalFilters({ ...localFilters, favoritesOnly: !localFilters.favoritesOnly })}
                className={`pl pl-interactive quick-status-tile quick-status-tile--favorites p-3 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer select-none relative overflow-hidden h-[105px] ${
                  localFilters.favoritesOnly
                    ? quickStatusTileClasses.favorites.active
                    : quickStatusTileClasses.favorites.inactive
                }`}
              >
                {localFilters.favoritesOnly && (
                  <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-white/20 text-white ring-1 ring-white/30 flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">♥</span>
                )}
                <span className="text-2xl leading-none flex items-center justify-center"><Heart className={`w-6 h-6 ${localFilters.favoritesOnly ? 'text-white fill-white' : 'text-rose-500 fill-rose-500'}`} /></span>
                <span className={`text-xs font-semibold mt-1 transition-colors ${localFilters.favoritesOnly ? 'text-white' : 'text-rose-900'}`}>{tr('filters.favoritesOnly')}</span>
              </button>

            </div>
          </div>

          <div className="flex flex-col gap-8">
          {category === 'afisha' && (
            <div className={`${sectionCardClass} order-2`}>
              <EventSpecialFilters
                subCategory={subCategory}
                filters={localFilters}
                setFilters={setLocalFilters}
              />
            </div>
          )}

          {category === 'life' && getLifeFields(subCategory).length > 0 && (
            <div className={`${sectionCardClass} order-2`}>
              <LifeSpecialFilters
                subCategory={subCategory}
                filters={localFilters}
                setFilters={setLocalFilters}
              />
            </div>
          )}

          {/* DRAGGABLE HISTOGRAM SECTION (PRICE) */}
          {(category !== 'life' || subCategory === 'life_jobs') && (
          <div className={`${sectionCardClass} order-1`}>
            {/* PRICING DUAL-SLIDER HISTOGRAM */}
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-2">
                <div className="space-y-0.5">
                  <span className={sectionTitleClass}>{tr('filters.priceRange')}</span>
                </div>
                <div>
                  <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                    {formatPriceWithMillionLabel(selectedPriceMin)} - {formatPriceWithMillionLabel(selectedPriceMax, isPriceMaxAtEdge && hasPricesAbove)} {pricePeriodLabel}
                  </span>
                </div>
              </div>

              {/* HISTOGRAM VISUAL BARS */}
              <div className="relative pt-6">
                <div className="flex items-end justify-between h-20 w-full px-2 gap-[3px]">
                  {histogramBins.map((bin, idx) => {
                    const isSelected = bin.endPrice >= selectedPriceMin && bin.startPrice <= selectedPriceMax;
                    const heightPercent = maxBinCount > 0 ? (bin.count / maxBinCount) * 100 : 0;
                    
                    return (
                      <div 
                        key={idx} 
                        className="flex-1 flex flex-col justify-end h-full group"
                        title={tr('filters.offersInRange', { count: bin.count, start: formatPriceWithMillionLabel(bin.startPrice), end: formatPriceWithMillionLabel(bin.endPrice, idx === histogramBins.length - 1 && hasPricesAbove) })}
                      >
                        <div 
                          className={`w-full rounded-t-[3px] transition-all duration-300 ${
                            isSelected 
                              ? 'bg-[#FF7A50]' 
                              : 'bg-gray-100 hover:bg-gray-200'
                          }`}
                          style={{ 
                            height: `${Math.max(4, heightPercent)}%` 
                          }}
                        />
                      </div>
                    );
                  })}
                </div>

                {/* THE DUAL RANGE SLIDER TRACK OVERLAY */}
                <div 
                  ref={trackRef}
                  onPointerDown={handleTrackPointerDown}
                  className="polzunok-dual relative h-6 mt-2 cursor-pointer touch-none flex items-center"
                >
                  <div className="absolute inset-x-0 h-1.5 bg-gray-100 rounded-full" />
                  <div 
                    className="absolute h-1.5 bg-[#FF7A50] rounded-full transition-all duration-[60ms]" 
                    style={{ left: `${minPct}%`, right: `${100 - maxPct}%` }}
                  />

                  {/* Left (Min) Handle */}
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      priceDragStartValue.current = selectedPriceMin;
                      latestPriceDragValue.current = selectedPriceMin;
                      setActiveDrag('min');
                    }}
                    className="absolute top-1/2 w-[18px] h-[18px] bg-[#FF7A50] rounded-full shadow-[0_2px_6px_rgba(255,122,80,0.4)] hover:scale-115 transition-transform z-20 -ml-[9px] cursor-pointer"
                    style={{ 
                      left: `${minPct}%`, 
                      transform: 'translateY(-50%)',
                      touchAction: 'none' 
                    }}
                  />

                  {/* Right (Max) Handle */}
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      priceDragStartValue.current = selectedPriceMax;
                      latestPriceDragValue.current = selectedPriceMax;
                      setActiveDrag('max');
                    }}
                    className="absolute top-1/2 w-[18px] h-[18px] bg-[#FF7A50] rounded-full shadow-[0_2px_6px_rgba(255,122,80,0.4)] hover:scale-115 transition-transform z-20 -ml-[9px] cursor-pointer"
                    style={{ 
                      left: `${maxPct}%`, 
                      transform: 'translateY(-50%)',
                      touchAction: 'none' 
                    }}
                  />
                </div>

                {renderSliderScaleLabels([
                  formatPriceWithMillionLabel(minBound),
                  formatPriceWithMillionLabel(Math.round((minBound + maxBound) / 2)),
                  formatPriceWithMillionLabel(maxBound, hasPricesAbove)
                ])}
              </div>
            </div>
          </div>
          )}
          {category === 'investments' && (() => {
            // Same slider as the housing "distance to sea" filter: minutes to the beach by Google travel time.
            const SEA_FIELD = 'distance_to_sea_minutes';
            const seaCap = 40;
            const seaMax = localFilters.investmentNumberRanges[SEA_FIELD]?.max;
            const sliderValue = seaMax ?? seaCap;
            return (
              <div className={`${sectionCardClass} order-1`}>
                <div className="flex justify-between items-center">
                  <span className={sectionTitleClass}>🛵 {tr('filters.distanceSea')}</span>
                  <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                    {seaMax === undefined
                      ? tr('filters.minutesPlusLabel', { count: seaCap })
                      : tr('filters.distanceToSeaValue', { count: seaMax })}
                  </span>
                </div>
                <div className="pt-2 relative">
                  <Polzunok
                    min={0}
                    max={seaCap}
                    step={5}
                    value={sliderValue}
                    onChange={value => setLocalFilters(current => {
                      const ranges = { ...current.investmentNumberRanges };
                      if (value >= seaCap) delete ranges[SEA_FIELD];
                      else ranges[SEA_FIELD] = { max: value };
                      return { ...current, investmentNumberRanges: ranges };
                    })}
                  />
                  {renderSliderScaleLabels([
                    tr('filters.nearBeach'),
                    tr('filters.minLabel', { count: 20 }),
                    tr('filters.minutesPlusLabel', { count: seaCap })
                  ])}
                </div>
              </div>
            );
          })()}
          {category === 'investments' && (
            <div className={`${sectionCardClass} order-2`}>
              <InvestmentFilters subCategory={subCategory} filters={localFilters} setFilters={setLocalFilters} listings={relevantListings} />
            </div>
          )}
          {category === 'ads' && (
            <div className={`${sectionCardClass} order-2`}>
              <div className="space-y-3">
                <span className={sectionTitleClass}>{tr('filters.classified.subCategory')}</span>
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                  {adsL3Options.map(option => {
                    const isSelected = subCategory === option.id;
                    const optionLabel = tr(`subcategory.${option.id}`);
                    return (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => {
                          if (isSelected) return;
                          setLocalFilters(current => ({
                            ...current,
                            classifiedSpecialSubCategory: option.id,
                            classifiedProductType: [],
                            classifiedSpecialOptions: {},
                            classifiedSpecialNumberRanges: {},
                            classifiedSpecialText: {},
                            classifiedSpecialDateRanges: {}
                          }));
                          onSubCategoryChange?.(option.id);
                        }}
                        title={optionLabel}
                        aria-label={optionLabel}
                        aria-pressed={isSelected}
                        className={`pl pl-interactive relative flex min-h-[88px] flex-col items-center justify-center gap-1.5 rounded-lg border bg-white p-2 transition cursor-pointer select-none ${
                          isSelected
                            ? 'selected border-[#FF7A50] ring-2 ring-[#FF7A50]/20 shadow-[0_10px_18px_rgba(255,122,80,0.12)]'
                            : 'border-[#E5E7EB] hover:border-[#FF7A50]'
                        }`}
                      >
                        <img
                          src={option.customImage || `/assets/images/category-icons/${categoryIconFile(option.icon)}.svg`}
                          alt=""
                          loading="lazy"
                          className="h-12 w-14 shrink-0 object-contain"
                          aria-hidden="true"
                        />
                        <span className="min-h-6 break-words text-center text-[10px] font-extrabold leading-3 text-[#1E293B]">
                          {optionLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <ClassifiedSpecialFilters
                key={subCategory}
                subCategory={subCategory}
                filters={localFilters}
                setFilters={setLocalFilters}
              />
              <ClassifiedConditionFilterSlider
                selected={localFilters.classifiedCondition}
                onChange={classifiedCondition => setLocalFilters(current => ({ ...current, classifiedCondition }))}
              />

              <div className="space-y-3">
                <span className={sectionTitleClass}>{tr('filters.classified.fulfillment')}</span>
                <div className="flex flex-wrap gap-2">
                  {CLASSIFIED_FULFILLMENT_OPTIONS.map(value => {
                    const isActive = localFilters.classifiedFulfillment.includes(value);
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => toggleArrayFilter('classifiedFulfillment', value)}
                        aria-pressed={isActive}
                        className={`pl pl-interactive transport-pill inline-flex min-h-10 items-center rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${
                          isActive
                            ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]'
                            : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'
                        }`}
                      >
                        {tr(`filters.classified.fulfillment.${value}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <span className={sectionTitleClass}>{tr('filters.classified.published')}</span>
                <div className="flex flex-wrap gap-2">
                  {CLASSIFIED_PUBLICATION_PERIOD_OPTIONS.map(value => {
                    const isActive = localFilters.classifiedPublishedWithin === value;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setLocalFilters({ ...localFilters, classifiedPublishedWithin: value })}
                        aria-pressed={isActive}
                        className={`pl pl-interactive transport-pill inline-flex min-h-10 items-center rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${
                          isActive
                            ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]'
                            : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'
                        }`}
                      >
                        {tr(`filters.classified.published.${value}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
          </div>

          {isDetailedTransportCategory && (
            <div className="contents">
              <div className={transportSectionClass}>
                <span className={sectionTitleClass}>{tr('filters.transport.models')}</span>
                {isScootersCategory ? (
                  <>
                    <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white/70 p-1.5">
                      {SCOOTER_MODEL_GROUPS.map(group => {
                        const isActive = activeScooterModelGroup === group.value;
                        return (
                          <button
                            key={group.value}
                            type="button"
                            onClick={() => setActiveScooterModelGroup(group.value)}
                            className={`pl pl-interactive transport-pill inline-flex min-h-8 items-center rounded-full px-3 py-1.5 text-[11px] font-extrabold transition cursor-pointer select-none ${
                              isActive
                                ? 'selected bg-[#FF7A50] text-white shadow-[0_8px_16px_rgba(255,122,80,0.16)]'
                                : 'bg-transparent text-[#64748B] hover:bg-white hover:text-[#1E293B]'
                            }`}
                          >
                            {tr(group.labelKey)}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {visibleScooterModels.map(model => {
                        const isActive = localFilters.vehicleModel.includes(model.value);
                        return (
                          <button
                            key={model.value}
                            type="button"
                            onClick={() => toggleArrayFilter('vehicleModel', model.value)}
                            className={`pl pl-interactive transport-pill inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${
                              isActive
                                ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]'
                                : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'
                            }`}
                          >
                            {model.label}
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : isMotorcyclesCategory ? (
                  <>
                    <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white/70 p-1.5">
                      {MOTORCYCLE_TYPE_GROUPS.map(type => {
                        const isActive = activeMotorcycleType === type.value;
                        return (
                          <button
                            key={type.value}
                            type="button"
                            onClick={() => {
                              setActiveMotorcycleType(type.value);
                              if (type.value === 'all' || activeMotorcycleModelGroup === 'all') return;
                              const activeBrandHasModels = MOTORCYCLE_MODEL_OPTIONS.some(model =>
                                model.group === activeMotorcycleModelGroup && (model.types as readonly string[]).includes(type.value)
                              );
                              if (!activeBrandHasModels) setActiveMotorcycleModelGroup('all');
                            }}
                            className={`pl pl-interactive transport-pill inline-flex min-h-8 items-center rounded-full px-3 py-1.5 text-[11px] font-extrabold transition cursor-pointer select-none ${
                              isActive
                                ? 'selected bg-[#1E293B] text-white shadow-[0_8px_16px_rgba(30,41,59,0.16)]'
                                : 'bg-transparent text-[#64748B] hover:bg-white hover:text-[#1E293B]'
                            }`}
                          >
                            {tr(type.labelKey)}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white/70 p-1.5">
                      {visibleMotorcycleModelGroups.map(group => {
                        const isActive = activeMotorcycleModelGroup === group.value;
                        return (
                          <button
                            key={group.value}
                            type="button"
                            onClick={() => setActiveMotorcycleModelGroup(group.value)}
                            className={`pl pl-interactive transport-pill inline-flex min-h-8 items-center rounded-full px-3 py-1.5 text-[11px] font-extrabold transition cursor-pointer select-none ${
                              isActive
                                ? 'selected bg-[#FF7A50] text-white shadow-[0_8px_16px_rgba(255,122,80,0.16)]'
                                : 'bg-transparent text-[#64748B] hover:bg-white hover:text-[#1E293B]'
                            }`}
                          >
                            {'label' in group ? group.label : tr(group.labelKey)}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {visibleMotorcycleModels.map(model => {
                        const isActive = localFilters.vehicleModel.includes(model.value);
                        return (
                          <button
                            key={model.value}
                            type="button"
                            onClick={() => toggleArrayFilter('vehicleModel', model.value)}
                            className={`pl pl-interactive transport-pill inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${
                              isActive
                                ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]'
                                : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'
                            }`}
                          >
                            {model.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => toggleArrayFilter('vehicleModel', 'motorcycle_other')}
                        className={`pl pl-interactive transport-pill inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${
                          localFilters.vehicleModel.includes('motorcycle_other')
                            ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]'
                            : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'
                        }`}
                      >
                        {tr('wizard.transport.modelGroup.other')}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white/70 p-1.5">
                      {CAR_TYPE_GROUPS.map(type => {
                        const isActive = activeCarType === type.value;
                        return (
                          <button
                            key={type.value}
                            type="button"
                            onClick={() => {
                              setActiveCarType(type.value);
                              if (type.value === 'all' || activeCarBrandGroup === 'all') return;
                              const activeBrandHasModels = CAR_MODEL_OPTIONS.some(model =>
                                model.brand === activeCarBrandGroup && (model.types as readonly string[]).includes(type.value)
                              );
                              if (!activeBrandHasModels) setActiveCarBrandGroup('all');
                            }}
                            className={`pl pl-interactive transport-pill inline-flex min-h-8 items-center rounded-full px-3 py-1.5 text-[11px] font-extrabold transition cursor-pointer select-none ${
                              isActive
                                ? 'selected bg-[#1E293B] text-white shadow-[0_8px_16px_rgba(30,41,59,0.16)]'
                                : 'bg-transparent text-[#64748B] hover:bg-white hover:text-[#1E293B]'
                            }`}
                          >
                            {tr(type.labelKey)}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap gap-1.5 rounded-2xl bg-white/70 p-1.5">
                      {visibleCarBrandGroups.map(group => {
                        const isActive = activeCarBrandGroup === group.value;
                        return (
                          <button
                            key={group.value}
                            type="button"
                            onClick={() => setActiveCarBrandGroup(group.value)}
                            className={`pl pl-interactive transport-pill inline-flex min-h-8 items-center rounded-full px-3 py-1.5 text-[11px] font-extrabold transition cursor-pointer select-none ${
                              isActive
                                ? 'selected bg-[#FF7A50] text-white shadow-[0_8px_16px_rgba(255,122,80,0.16)]'
                                : 'bg-transparent text-[#64748B] hover:bg-white hover:text-[#1E293B]'
                            }`}
                          >
                            {'label' in group ? group.label : tr(group.labelKey)}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {visibleCarModels.map(model => {
                        const isActive = localFilters.vehicleModel.includes(model.value);
                        return (
                          <button
                            key={model.value}
                            type="button"
                            onClick={() => toggleArrayFilter('vehicleModel', model.value)}
                            className={`pl pl-interactive transport-pill inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${
                              isActive
                                ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]'
                                : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'
                            }`}
                          >
                            {model.label}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {(isMotorcyclesCategory || isCarsCategory) && (
                <div className={transportSectionClass}>
                  <div className="flex items-center justify-between gap-3">
                    <span className={sectionTitleClass}>
                      {tr(isCarsCategory
                        ? 'filters.transport.engineDisplacementLiters'
                        : 'filters.transport.engineDisplacement')}
                    </span>
                    <span className="pl inline-flex rounded-lg bg-[#FF7A50]/10 px-2.5 py-1 text-xs font-semibold text-[#FF7A50]">
                      {isCarsCategory
                        ? tr('filters.transport.engineDisplacementRangeLiters', {
                            min: (localFilters.vehicleEngineDisplacementMin / 1000).toFixed(1),
                            max: (localFilters.vehicleEngineDisplacementMax / 1000).toFixed(1)
                          })
                        : tr('filters.transport.engineDisplacementRange', {
                            min: localFilters.vehicleEngineDisplacementMin,
                            max: localFilters.vehicleEngineDisplacementMax
                          })}
                    </span>
                  </div>
                  <div className="space-y-2 pt-2">
                    <DualRangeSlider
                      min={engineDisplacementMin}
                      max={engineDisplacementMax}
                      step={isCarsCategory ? 100 : 1}
                      minValue={localFilters.vehicleEngineDisplacementMin}
                      maxValue={localFilters.vehicleEngineDisplacementMax}
                      minAriaLabel={tr(
                        isCarsCategory
                          ? 'filters.transport.engineDisplacementFromLiters'
                          : 'filters.transport.engineDisplacementFrom',
                        { value: isCarsCategory ? (localFilters.vehicleEngineDisplacementMin / 1000).toFixed(1) : localFilters.vehicleEngineDisplacementMin }
                      )}
                      maxAriaLabel={tr(
                        isCarsCategory
                          ? 'filters.transport.engineDisplacementToLiters'
                          : 'filters.transport.engineDisplacementTo',
                        { value: isCarsCategory ? (localFilters.vehicleEngineDisplacementMax / 1000).toFixed(1) : localFilters.vehicleEngineDisplacementMax }
                      )}
                      onChange={(minValue, maxValue) => setLocalFilters({
                        ...localFilters,
                        vehicleEngineDisplacementMin: minValue,
                        vehicleEngineDisplacementMax: maxValue
                      })}
                    />
                    <div className="flex justify-between text-[10.5px] font-semibold text-[#64748B]">
                      <span>{isCarsCategory ? (engineDisplacementMin / 1000).toFixed(1) : engineDisplacementMin}</span>
                      <span>{isCarsCategory ? (engineDisplacementMax / 1000).toFixed(1) : engineDisplacementMax}</span>
                    </div>
                  </div>
                </div>
              )}

              <div className={transportSectionClass}>
                <span className={sectionTitleClass}>{tr('filters.transport.color')}</span>
                <div className="flex flex-wrap gap-3">
                  {SCOOTER_COLOR_OPTIONS.map(color => {
                    const isActive = localFilters.vehicleColor.includes(color);
                    const colorLabel = tr(`filters.transport.color.${color}`);
                    const isExclusive = color === 'exclusive';
                    const ariaLabel = isExclusive ? tr('filters.transport.color.exclusiveHint') : colorLabel;
                    const exclusiveLabel = tr('filters.transport.color.exclusiveShort');

                    if (isExclusive) {
                      return (
                        <button
                          key={color}
                          type="button"
                          aria-label={ariaLabel}
                          title={ariaLabel}
                          aria-pressed={isActive}
                          onClick={() => toggleArrayFilter('vehicleColor', color)}
                          className={`pl pl-interactive relative h-10 w-[116px] shrink-0 rounded-full border transition cursor-pointer select-none ${
                            isActive
                              ? 'border-[#FF7A50] ring-4 ring-[#FF7A50]/18 shadow-[0_10px_18px_rgba(255,122,80,0.16)]'
                              : 'border-white ring-1 ring-[#1E293B]/10 hover:ring-[#FF7A50]/45'
                          }`}
                        >
                          <span
                            className="absolute inset-1 flex items-center justify-center rounded-full border border-[#1E293B]/10 bg-[linear-gradient(115deg,#7C3AED_0%,#EC4899_48%,#38BDF8_100%)] px-3 text-[10px] font-black uppercase leading-none text-white shadow-inner"
                          >
                            {exclusiveLabel}
                          </span>
                          {isActive && (
                            <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#FF7A50] text-white ring-2 ring-white">
                              <Check className="h-2.5 w-2.5" strokeWidth={3} />
                            </span>
                          )}
                        </button>
                      );
                    }

                    return (
                      <button
                        key={color}
                        type="button"
                        aria-label={ariaLabel}
                        title={ariaLabel}
                        aria-pressed={isActive}
                        onClick={() => toggleArrayFilter('vehicleColor', color)}
                        className={`pl pl-interactive relative h-10 w-10 rounded-full border transition cursor-pointer select-none shrink-0 ${
                          isActive
                            ? 'border-[#FF7A50] ring-4 ring-[#FF7A50]/18 shadow-[0_10px_18px_rgba(255,122,80,0.16)]'
                            : 'border-white ring-1 ring-[#1E293B]/10 hover:ring-[#FF7A50]/45'
                        }`}
                      >
                        <span className="absolute inset-1 rounded-full border border-[#1E293B]/10" style={{ backgroundColor: getVehicleColorSwatch(color) }} />
                        {isActive && (
                          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#FF7A50] text-white ring-2 ring-white">
                            <Check className="h-2.5 w-2.5" strokeWidth={3} />
                          </span>
                        )}
                        <span className="sr-only">
                          {colorLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={transportSectionClass}>
                <div className="flex justify-between items-center">
                  <span className={sectionTitleClass}>{tr('filters.transport.year')}</span>
                  <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                    {vehicleYearLabel}
                  </span>
                </div>

                <div className="pt-2 relative">
                  <Polzunok
                    min={0}
                    max={8}
                    step={1}
                    value={vehicleYearSliderValue}
                    onChange={idx => {
                      setLocalFilters({
                        ...localFilters,
                        vehicleYear: [],
                        vehicleYearMin: idx === 8 ? 0 : currentVehicleYear - idx
                      });
                    }}
                  />
                  {renderSliderScaleLabels([
                    currentVehicleYear,
                    currentVehicleYear - 1,
                    currentVehicleYear - 2,
                    currentVehicleYear - 3,
                    currentVehicleYear - 4,
                    currentVehicleYear - 5,
                    currentVehicleYear - 6,
                    currentVehicleYear - 7,
                    tr('filters.transport.year.any')
                  ])}
                </div>
              </div>

              <div className={transportSectionClass}>
                <span className={sectionTitleClass}>{tr('filters.transport.condition')}</span>
                <div className="grid grid-cols-3 gap-2.5">
                  {SCOOTER_CONDITION_OPTIONS.map((condition, index) => {
                    const isActive = localFilters.vehicleCondition.includes(condition);
                    const conditionLabel = tr(`filters.transport.condition.${condition}`);
                    return (
                      <button
                        key={condition}
                        type="button"
                        aria-label={conditionLabel}
                        title={conditionLabel}
                        aria-pressed={isActive}
                        onClick={() => toggleArrayFilter('vehicleCondition', condition)}
                        className={`pl pl-interactive relative aspect-square overflow-hidden rounded-2xl border transition cursor-pointer select-none ${
                          isActive
                            ? 'border-[#FF7A50] ring-4 ring-[#FF7A50]/18 shadow-[0_12px_24px_rgba(255,122,80,0.18)]'
                            : 'border-white ring-1 ring-[#1E293B]/10 hover:ring-[#FF7A50]/45'
                        }`}
                      >
                        <span
                          className="absolute inset-0 bg-cover bg-center transition-transform duration-300 hover:scale-105"
                          style={{
                            backgroundImage: `url(${isCarsCategory
                              ? carConditionSprite
                              : isMotorcyclesCategory
                                ? motorcycleConditionSprite
                                : scooterConditionSprite})`,
                            backgroundSize: '300% 100%',
                            backgroundPosition: `${index * 50}% center`
                          }}
                        />
                        <span className="absolute inset-0 bg-gradient-to-t from-[#1E293B]/20 via-transparent to-white/5" />
                        <span className="absolute left-2 top-2 max-w-[calc(100%-1rem)] rounded-full bg-white/88 px-2.5 py-1 text-[10px] font-extrabold leading-tight text-[#1E293B] shadow-[0_8px_18px_rgba(15,23,42,0.14)] backdrop-blur-md">
                          {conditionLabel}
                        </span>
                        {isActive && (
                          <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#FF7A50] text-white ring-2 ring-white">
                            <Check className="h-3 w-3" strokeWidth={3} />
                          </span>
                        )}
                        <span className="sr-only">{conditionLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className={transportSectionClass}>
                <span className={sectionTitleClass}>{tr('filters.transport.delivery')}</span>
                <button
                  type="button"
                  onClick={handleFreeDeliveryToggle}
                  aria-pressed={localFilters.freeDeliveryToAddressOnly}
                  className={`pl pl-interactive w-full rounded-2xl border p-4 transition cursor-pointer select-none flex items-center justify-between gap-4 text-left ${
                    localFilters.freeDeliveryToAddressOnly
                      ? 'selected border-[#FF7A50] bg-[#FF7A50]/12 shadow-[0_10px_22px_rgba(255,122,80,0.12)]'
                      : 'border-[#E5E7EB] bg-white hover:border-[#FF7A50]/60'
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-extrabold text-[#1E293B] leading-tight">
                      {tr('filters.transport.delivery.toSelectedAddress')}: {deliveryAddressLabel}
                    </span>
                  </div>
                  <span className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                    localFilters.freeDeliveryToAddressOnly ? 'bg-[#FF7A50]' : 'bg-[#CBD5E1]'
                  }`}>
                    <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
                      localFilters.freeDeliveryToAddressOnly ? 'translate-x-6' : 'translate-x-1'
                    }`} />
                  </span>
                </button>
              </div>

              <div className={transportSectionClass}>
                <span className={sectionTitleClass}>{tr('filters.transport.sellerType')}</span>
                <div className="flex flex-wrap gap-2">
                  {SCOOTER_SELLER_TYPE_OPTIONS.map(type => {
                    const isActive = localFilters.sellerType.includes(type);
                    return (
                      <button
                        key={type}
                        type="button"
                        onClick={() => toggleArrayFilter('sellerType', type)}
                        aria-pressed={isActive}
                        className={`pl pl-interactive transport-pill inline-flex min-h-10 items-center gap-2 rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${
                          isActive
                            ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]'
                            : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'
                        }`}
                      >
                        {tr(`filters.transport.sellerType.${type}`)}
                      </button>
                    );
                  })}
                </div>
              </div>

              {isCarsCategory && (
                <>
                  <div className={`${transportSectionClass} grid grid-cols-[auto_minmax(0,1fr)] items-start gap-10`}>
                    <div className="space-y-3">
                      <span className={sectionTitleClass}>{tr('filters.transport.driver')}</span>
                      <div className="flex flex-wrap gap-x-3 gap-y-3">
                        <FilterImageOption
                          label={tr('filters.transport.driver.with_driver')}
                          image={driverWithIcon}
                          isActive={localFilters.vehicleDriverOption.includes('with_driver')}
                          onClick={() => setLocalFilters({
                            ...localFilters,
                            vehicleDriverOption: ['with_driver'],
                            transmission: []
                          })}
                        />
                        <FilterImageOption
                          label={tr('filters.transport.driver.without_driver')}
                          image={driverWithoutIcon}
                          isActive={isWithoutDriverSelected}
                          onClick={() => setLocalFilters({
                            ...localFilters,
                            vehicleDriverOption: ['without_driver']
                          })}
                        />
                      </div>
                    </div>

                    {isWithoutDriverSelected && (
                      <div className="space-y-3">
                        <span className={sectionTitleClass}>{tr('filters.transport.transmission')}</span>
                        <div className="flex flex-wrap gap-x-3 gap-y-3">
                          <FilterImageOption
                            label={tr('filters.transport.transmission.automatic')}
                            image={transmissionAutomaticIcon}
                            isActive={localFilters.transmission.includes('automatic')}
                            onClick={() => toggleArrayFilter('transmission', 'automatic')}
                          />
                          <FilterImageOption
                            label={tr('filters.transport.transmission.manual')}
                            image={transmissionManualIcon}
                            isActive={localFilters.transmission.includes('manual')}
                            onClick={() => toggleArrayFilter('transmission', 'manual')}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className={transportSectionClass}>
                    <span className={sectionTitleClass}>{tr('filters.transport.fuel')}</span>
                    <div className="flex flex-wrap gap-x-3 gap-y-3">
                      {[
                        ['gasoline', fuelGasolineIcon, 'translate-x-1'],
                        ['diesel', fuelDieselIcon, ''],
                        ['hybrid', fuelHybridIcon, ''],
                        ['electric', fuelElectricIcon, '-translate-x-1'],
                        ['gas', fuelGasIcon, '']
                      ].map(([value, image, imageClassName]) => (
                        <FilterImageOption
                          key={value}
                          label={tr(`filters.transport.fuel.${value}`)}
                          image={image}
                          imageClassName={imageClassName}
                          isActive={localFilters.vehicleFuelType.includes(value)}
                          onClick={() => toggleArrayFilter('vehicleFuelType', value)}
                        />
                      ))}
                    </div>
                  </div>

                  <div className={transportSectionClass}>
                    <span className={sectionTitleClass}>{tr('filters.transport.luggageCapacity')}</span>
                    <div className="flex flex-wrap gap-x-3 gap-y-3">
                      {([ 
                        [2, luggage2Icon],
                        [4, luggage4Icon],
                        [6, luggage6Icon],
                        [8, luggage8Icon]
                      ] as const).map(([value, image]) => {
                        const isActive = localFilters.vehicleLuggageCapacity.includes(value);
                        return (
                          <FilterImageOption
                            key={value}
                            onClick={() => setLocalFilters({
                              ...localFilters,
                              vehicleLuggageCapacity: isActive
                                ? localFilters.vehicleLuggageCapacity.filter(item => item !== value)
                                : [...localFilters.vehicleLuggageCapacity, value]
                            })}
                            label={tr('filters.transport.luggageCapacityValue', { count: value })}
                            image={image}
                            isActive={isActive}
                            wide
                          />
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              <div className={transportSectionClass}>
                <span className={sectionTitleClass}>{tr('filters.transport.features')}</span>
                <div className={`grid gap-2.5 ${isCarsCategory ? 'grid-cols-3' : 'grid-cols-2'}`}>
                  {(isCarsCategory ? [
                    { key: 'absOnly' as const, labelKey: 'filters.transport.features.abs', Icon: ShieldCheck },
                    { key: 'airbagOnly' as const, labelKey: 'filters.transport.features.airbag', Icon: Shield },
                    { key: 'rearCameraOnly' as const, labelKey: 'filters.transport.features.rearCamera', Icon: Camera },
                    { key: 'parkingSensorsOnly' as const, labelKey: 'filters.transport.features.parkingSensors', Icon: Wifi },
                    { key: 'sunroofOnly' as const, labelKey: 'filters.transport.features.sunroof', Icon: Home },
                    { key: 'leatherInteriorOnly' as const, labelKey: 'filters.transport.features.leatherInterior', Icon: Package },
                    { key: 'childSeatOnly' as const, labelKey: 'filters.transport.features.childSeat', Icon: UsersRound },
                    { key: 'roofRackOnly' as const, labelKey: 'filters.transport.features.roofRack', Icon: Package },
                    { key: 'insuranceOnly' as const, labelKey: 'filters.transport.features.insurance', Icon: Shield }
                  ] : [
                    { key: 'keylessOnly' as const, labelKey: 'filters.transport.features.keyless', Icon: Key },
                    { key: 'absOnly' as const, labelKey: 'filters.transport.features.abs', Icon: ShieldCheck },
                    { key: 'surfRackOnly' as const, labelKey: 'filters.transport.features.surfRack', Icon: Waves },
                    { key: 'insuranceOnly' as const, labelKey: 'filters.transport.features.insurance', Icon: Shield }
                  ]).map(({ key, labelKey, Icon }) => {
                    const isActive = localFilters[key];
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setLocalFilters({ ...localFilters, [key]: !isActive })}
                        aria-pressed={isActive}
                        className={`pl pl-interactive rounded-2xl border p-3 transition cursor-pointer select-none flex items-center justify-between gap-2 text-left ${
                          isActive
                            ? 'selected border-[#FF7A50] bg-[#FF7A50]/12 shadow-[0_10px_22px_rgba(255,122,80,0.12)]'
                            : 'border-[#E5E7EB] bg-white hover:border-[#FF7A50]/60'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#FF7A50]' : 'text-[#64748B]'}`} />
                          <span className="truncate text-xs font-extrabold text-[#1E293B] leading-tight">
                            {tr(labelKey)}
                          </span>
                        </span>
                        <span className={`relative h-6 w-10 shrink-0 rounded-full transition-colors ${
                          isActive ? 'bg-[#FF7A50]' : 'bg-[#CBD5E1]'
                        }`}>
                          <span className={`absolute top-1 h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
                            isActive ? 'translate-x-5' : 'translate-x-1'
                          }`} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {category === 'services' && (
            <div className="mt-5 space-y-5">
              <ServiceSubcategoryChoices
                subCategory={subCategory}
                selected={localFilters.serviceSubcategories || []}
                multiple
                onChange={values => setLocalFilters(current => ({ ...current, serviceFilterCategory: subCategory, serviceSubcategories: values }))}
                licensed={!!localFilters.serviceLicensedOnly}
                certified={!!localFilters.serviceCertifiedOnly}
                onLicenseChange={value => setLocalFilters(current => ({ ...current, serviceFilterCategory: subCategory, serviceLicensedOnly: value }))}
                onCertificatesChange={value => setLocalFilters(current => ({ ...current, serviceFilterCategory: subCategory, serviceCertifiedOnly: value }))}
              />
              {([
                { key: 'serviceFormats', label: 'wizard.services.format', prefix: 'wizard.services.format', options: ['provider_place', 'client_visit', 'online', 'specified_place'] },
                { key: 'serviceLanguages', label: 'wizard.services.languages', prefix: 'wizard.services.language', options: ['ru', 'en', 'id', 'other'] },
                { key: 'servicePriceTypes', label: 'wizard.services.priceType', prefix: 'wizard.services.priceType', options: ['fixed', 'from', 'hourly', 'per_lesson', 'project', 'negotiable'] },
                { key: 'serviceAvailability', label: 'wizard.services.availability', prefix: 'wizard.services.availability', options: ['appointment', 'today', '24_7'] }
              ] as const).map(group => (
                <fieldset key={group.key} className="min-w-0 space-y-3">
                  <legend className={sectionTitleClass}>{tr(group.label)}</legend>
                  {group.key === 'serviceLanguages' ? (
                    <ServiceLanguageChoices
                      selected={localFilters.serviceLanguages ?? []}
                      onToggle={value => setLocalFilters(current => {
                        const selected = current.serviceLanguages ?? [];
                        return {
                          ...current,
                          serviceLanguages: selected.includes(value)
                            ? selected.filter(option => option !== value)
                            : [...selected, value]
                        };
                      })}
                    />
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {group.options.map(value => (
                        <button
                            key={value}
                            type="button"
                            className={`pl pl-interactive transport-pill inline-flex min-h-10 max-w-full items-center rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${(localFilters[group.key] ?? []).includes(value) ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]' : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'}`}
                            aria-pressed={(localFilters[group.key] ?? []).includes(value)}
                            onClick={() => setLocalFilters(current => {
                              const selected = current[group.key] ?? [];
                              return { ...current, [group.key]: selected.includes(value) ? selected.filter(option => option !== value) : [...selected, value] };
                            })}
                          >
                          <span className="min-w-0 break-words">{tr(`${group.prefix}.${value}`)}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </fieldset>
              ))}
              <fieldset className="min-w-0 space-y-3">
                <legend className={sectionTitleClass}>{tr('filters.services.experienceMin')}</legend>
                <div className="flex justify-end">
                  <span className="pl inline-flex rounded-lg bg-[#FF7A50]/10 px-2.5 py-1 text-xs font-semibold text-[#FF7A50]">{localFilters.serviceExperienceMin || 0}</span>
                </div>
                <Polzunok
                  min={0}
                  max={5}
                  step={1}
                  value={localFilters.serviceExperienceMin || 0}
                  onChange={value => setLocalFilters({ ...localFilters, serviceExperienceMin: value })}
                />
                {renderSliderScaleLabels(['0', '1', '2', '3', '4', '5'])}
              </fieldset>
              <div className="flex flex-wrap gap-2">
              {([
                ['serviceUrgentOnly', 'wizard.services.urgent'],
                ['serviceFreeConsultationOnly', 'wizard.services.freeConsultation']
              ] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={!!localFilters[key]}
                  onClick={() => setLocalFilters(current => ({ ...current, [key]: !current[key] }))}
                  className={`pl pl-interactive transport-pill inline-flex min-h-10 max-w-full items-center rounded-full border px-4 py-2 text-xs font-extrabold transition cursor-pointer select-none ${localFilters[key] ? 'selected border-[#FF7A50] bg-[#FF7A50] text-white shadow-[0_10px_18px_rgba(255,122,80,0.18)]' : 'border-[#E5E7EB] bg-white text-[#1E293B] hover:border-[#FF7A50] hover:text-[#FF7A50]'}`}
                >
                  <span className="min-w-0 break-words">{tr(label)}</span>
                </button>
              ))}
              </div>
            </div>
          )}

          {isHousingCategory && (
          <div className="contents">
          <div className={housingSectionCardClass}>
            <div className="flex justify-between items-center">
              <span className={sectionTitleClass}>🛵 {tr('filters.distanceSea')}</span>
                <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                  {localFilters.distanceToSeaMax >= 40
                    ? tr('filters.minutesPlusLabel', { count: 40 })
                    : tr('filters.distanceToSeaValue', { count: localFilters.distanceToSeaMax })}
                </span>
            </div>

            <div className="pt-2 relative">
              <Polzunok
                min={0}
                max={40}
                step={5}
                value={localFilters.distanceToSeaMax}
                onChange={value => setLocalFilters({ ...localFilters, distanceToSeaMin: 0, distanceToSeaMax: value })}
              />
              {renderSliderScaleLabels([
                tr('filters.nearBeach'),
                tr('filters.minLabel', { count: 20 }),
                tr('filters.minutesPlusLabel', { count: 40 })
              ])}
            </div>
          </div>

          {/* DYNAMIC METRIC-SPECIFIC ADVANCED SECTIONS */}
          {/* 1. Rooms or area */}
          {subCategory === 'private_suite' ? (
            <div className={housingSectionCardClass}>
              <div className="flex justify-between items-center">
                <span className={sectionTitleClass}>📐 {tr('filters.area')}</span>
                <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                  {tr('filters.fromArea', { count: localFilters.areaMin !== undefined ? localFilters.areaMin : 5 })}
                </span>
              </div>
              
              <div className="pt-2 relative">
                <Polzunok
                  min={5}
                  max={55}
                  step={5}
                  value={localFilters.areaMin !== undefined ? localFilters.areaMin : 5}
                  onChange={value => setLocalFilters({ ...localFilters, areaMin: value })}
                />
                {renderSliderScaleLabels([
                  tr('filters.areaValue', { count: 5 }),
                  tr('filters.areaValue', { count: 30 }),
                  tr('filters.areaValuePlus', { count: 55 })
                ])}
              </div>
            </div>
          ) : subCategory === 'private_room' ? null : (
            <div className={housingSectionCardClass}>
              <div className="flex justify-between items-center">
                <span className={sectionTitleClass}>🏢 {tr('filters.rooms')}</span>
                <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                  {tr('filters.fromRooms', { count: localFilters.roomsMin })}
                </span>
              </div>
              
              <div className="pt-2 relative">
                <Polzunok
                  min={1}
                  max={9}
                  step={1}
                  value={localFilters.roomsMin}
                  onChange={value => setLocalFilters({ ...localFilters, roomsMin: value, roomsMax: 9 })}
                />
                {renderSliderScaleLabels([
                  tr('filters.fromRooms', { count: 1 }),
                  tr('filters.roomsValue', { count: 5 }),
                  tr('filters.roomsValuePlus', { count: 9 })
                ])}
              </div>
            </div>
          )}

          {/* 4. Interior and design */}
          <div className={housingSectionClass}>
            <span className={sectionTitleClass}>🎨 {tr('filters.section.interior')}</span>
            <div className="grid grid-cols-4 gap-2">
              {[
                { value: 'basic', label: 'Basic', icon: '🪑' },
                { value: 'bali_style', label: 'Bali style', icon: '🎋' },
                { value: 'modern', label: 'Modern', icon: '🛋️' },
                { value: 'luxury', label: 'Luxury', icon: '👑' }
              ].map(style => {
                const isActive = localFilters.interiorStyle.includes(style.value);
                return (
                  <button
                    key={style.value}
                    type="button"
                    onClick={() => toggleArrayFilter('interiorStyle', style.value)}
                  className={`pl pl-interactive p-2 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer select-none relative overflow-hidden h-[100px] ${
                      isActive
                        ? 'bg-[#FF7A50]/10 border-[#FF7A50] text-[#FF7A50] font-bold shadow-sm scale-102'
                        : 'bg-white border-[#E5E7EB] text-gray-655 hover:border-[#FF7A50] hover:bg-gray-50/40'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-[900] z-10 animate-scale-up">✓</span>
                    )}
                    <span className="text-3xl leading-none">{style.icon}</span>
                    <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(style)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* DYNAMIC FOR PRIVATE_ROOM: TYPE OF OBJECT */}
          {subCategory === 'private_room' && (
            <div className={housingSectionClass}>
              <span className={sectionTitleClass}>🏘️ {tr('filters.section.objectType')}</span>
              <div className={`grid gap-2.5 ${subCategory === 'private_room' ? 'grid-cols-3 sm:grid-cols-6' : 'grid-cols-3'}`}>
                {(subCategory === 'private_room'
                  ? [
                    { value: 'Guesthouse (privet room, shared property)', label: 'Guesthouse', icon: '🌴' },
                    { value: 'Home stay (Host on-site)', label: 'Homestay', icon: '🏠' },
                    { value: 'Hotel (privet room)', label: 'Hotel', icon: '🏨' },
                    { value: 'Bungalow (standalone unit)', label: 'Bungalow', icon: '🛖' },
                    { value: 'Villa / House (privet room)', label: 'Villa, House', icon: '🏘️' },
                    { value: 'Apartment (privet room)', label: 'Apartment', icon: '🏢' }
                  ]
                  : [
                    { value: 'Apartment Complex (privet unit)', label: 'Apartment', icon: '🏢' }
                  ]).map(t => {
                  const isActive = localFilters.housingType.includes(t.value);
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => toggleArrayFilter('housingType', t.value)}
                    className={`pl pl-interactive p-3 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer relative h-[105px] ${
                        isActive
                          ? 'bg-[#FF7A50]/10 border-[#FF7A50] text-[#FF7A50] font-bold shadow-sm scale-102 font-sans'
                          : 'bg-white border-[#E5E7EB] text-gray-655 hover:border-[#FF7A50] hover:bg-white'
                      }`}
                    >
                      {isActive && (
                        <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                      )}
                      <span className="text-3xl leading-none">{t.icon}</span>
                      <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(t)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 5. Object type or complex density */}
          {(subCategory === 'private_suite' || subCategory === 'private_room') ? (
            <div className={housingSectionClass}>
                <span className={sectionTitleClass}>🍃 {tr('filters.section.density')}</span>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { value: 'cozy', label: 'Cozy', icon: '🍃' },
                  { value: 'medium', label: 'Medium', icon: '🍀' },
                  { value: 'large', label: 'Large', icon: '🌿' }
                ].map(density => {
                  const isActive = localFilters.densityType.includes(density.value);
                  return (
                    <button
                      key={density.value}
                      type="button"
                      onClick={() => toggleArrayFilter('densityType', density.value)}
                      className={`pl pl-interactive p-3.5 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer select-none relative overflow-hidden h-[105px] ${
                        isActive
                          ? 'bg-[#FF7A50]/15 border-[#FF7A50] text-[#FF7A50] font-bold shadow-xs scale-102'
                          : 'bg-white border-[#E5E7EB] text-gray-600 hover:border-[#FF7A50] hover:bg-white'
                      }`}
                    >
                      {isActive && (
                        <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                      )}
                      <span className="text-3xl leading-none">{density.icon}</span>
                      <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(density)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className={housingSectionClass}>
              <span className={sectionTitleClass}>🏘️ {tr('filters.section.objectType')}</span>
              <div className="grid grid-cols-3 gap-3">
                {[
                  { value: 'Privet Villa (must pool)', label: 'Villa', icon: '🏘️' },
                  { value: 'House (no pool)', label: 'House', icon: '🏡' },
                  { value: 'Bungalow (standalone unit)', label: 'Bungalow', icon: '🛖' }
                ].map(t => {
                  const isActive = localFilters.housingType.includes(t.value);
                  return (
                    <button
                      key={t.value}
                      type="button"
                      onClick={() => toggleArrayFilter('housingType', t.value)}
                    className={`pl pl-interactive p-4 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer relative h-[105px] ${
                        isActive
                          ? 'bg-[#FF7A50]/10 border-[#FF7A50] text-[#FF7A50] font-bold shadow-sm scale-102'
                          : 'bg-white border-[#E5E7EB] text-gray-655 hover:border-[#FF7A50] hover:bg-white'
                      }`}
                    >
                      {isActive && (
                        <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                      )}
                      <span className="text-4xl leading-none">{t.icon}</span>
                      <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(t)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. Territory */}
          <div className={housingSectionClass}>
            <span className={sectionTitleClass}>🏡 {tr('filters.section.territory')}</span>
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { value: 'private', label: 'Private', icon: '🔒' },
                { value: 'shared', label: 'Shared', icon: '👥' },
                { value: 'resort', label: 'Resort', icon: '✨' }
              ].map(t => {
                const isActive = localFilters.territoryType.includes(t.value);
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => toggleArrayFilter('territoryType', t.value)}
                    className={`pl pl-interactive p-3.5 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer h-[105px] relative ${
                      isActive
                        ? 'bg-[#FF7A50]/10 border-[#FF7A50] text-[#FF7A50] font-bold shadow-sm'
                        : 'bg-white border-[#E5E7EB] text-gray-655 hover:border-[#FF7A50]'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                    )}
                    <span className="text-3xl leading-none">{t.icon}</span>
                    <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(t)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 8. Beds */}
          <div className={housingSectionClass}>
            <span className={sectionTitleClass}>🛌 {tr('filters.section.beds')}</span>
            <div className="grid grid-cols-4 gap-2">
              {[
                { value: 'queen_size', label: 'Queen size', icon: '🛏️' },
                { value: 'king_size', label: 'King size', icon: '👑' },
                ...(subCategory === 'private_room' ? [] : [
                  { value: 'single_1', label: '1 single bed', icon: '🧸' },
                  { value: 'single_2', label: '2 single beds', icon: '🛌' }
                ])
              ].map(bed => {
                const isActive = localFilters.bedType.includes(bed.value);
                return (
                  <button
                    key={bed.value}
                    type="button"
                    onClick={() => toggleArrayFilter('bedType', bed.value)}
                    className={`pl pl-interactive p-2 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer h-[105px] relative ${
                      isActive
                        ? 'bg-[#FF7A50]/15 border-[#FF7A50] text-[#FF7A50] font-bold shadow-sm scale-102'
                        : 'bg-white border-[#E5E7EB] text-gray-655 hover:border-[#FF7A50]'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                    )}
                    <span className="text-3xl leading-none my-0.5">{bed.icon}</span>
                    <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(bed)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 9. Kitchen */}
          <div className={housingSectionCardClass}>
            <div className="flex justify-between items-center">
              <span className={sectionTitleClass}>🍳 {tr('filters.section.kitchen')}</span>
              <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                {kitchenLabel}
              </span>
            </div>

            <div className="pt-2 relative">
              <Polzunok
                min={0}
                max={2}
                step={1}
                value={
                  localFilters.kitchenType.includes('equipped') || localFilters.kitchenType.includes('private_equipped') ? 2 :
                  localFilters.kitchenType.includes('basic') || localFilters.kitchenType.includes('private_basic') ? 1 : 0
                }
                onChange={v => {
                  if (v === 2) {
                    setLocalFilters({ ...localFilters, kitchenType: ['equipped'] });
                  } else if (v === 1) {
                    setLocalFilters({ ...localFilters, kitchenType: ['basic'] });
                  } else {
                    setLocalFilters({ ...localFilters, kitchenType: [] });
                  }
                }}
              />
              {renderSliderScaleLabels([
                tr('filters.kitchen.any'),
                tr('filters.kitchen.basic'),
                tr('filters.kitchen.equipped')
              ])}
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  if (hasPrivateKitchen) {
                    setLocalFilters({
                      ...localFilters,
                      kitchenType: localFilters.kitchenType.filter(type => type !== 'private_basic' && type !== 'private_equipped')
                    });
                  } else {
                    const privateKitchenType = baseKitchenType === 'equipped' ? 'private_equipped' : 'private_basic';
                    setLocalFilters({
                      ...localFilters,
                      kitchenType: [
                        ...localFilters.kitchenType.filter(type => type !== 'basic' && type !== 'equipped'),
                        privateKitchenType
                      ]
                    });
                  }
                }}
                className={`pl pl-muted-option pl-interactive p-3 rounded-2xl w-full flex items-center justify-between transition cursor-pointer select-none ${
                  hasPrivateKitchen
                    ? 'filter-muted-choice--active'
                    : 'text-gray-655'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="text-xl">🍽️</span>
                  <span className="text-xs font-semibold text-[#1E293B]">Своя кухня</span>
                </div>
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                  hasPrivateKitchen
                    ? 'border-[#FF7A50] bg-[#FF7A50] text-white'
                    : 'border-[#E5E7EB] bg-white'
                }`}>
                  {hasPrivateKitchen && <span className="filter-muted-choice-check text-[10px] font-bold">✓</span>}
                </div>
              </button>
            </div>
          </div>

          {/* 10. Pool */}
          <div className={housingSectionCardClass}>
            <div className="flex justify-between items-center">
              <span className={sectionTitleClass}>💦 {tr('filters.section.pool')}</span>
              <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                {localFilters.poolType.includes('private') && localFilters.poolType.includes('infinity') ? infinityPoolLabel :
                 localFilters.poolType.includes('shared') && localFilters.poolType.includes('infinity') ? infinityPoolLabel :
                 localFilters.poolType.includes('private') ? tr('details.option.poolType.private') :
                 localFilters.poolType.includes('shared') ? tr('details.option.poolType.shared') : tr('filters.pool.any')}
              </span>
            </div>

            <div className="pt-2 relative">
              <Polzunok
                min={0}
                max={2}
                step={1}
                value={
                  localFilters.poolType.includes('private') ? 2 :
                  localFilters.poolType.includes('shared') ? 1 : 0
                }
                onChange={v => {
                  const hasInfinity = localFilters.poolType.includes('infinity');
                  if (v === 2) {
                    setLocalFilters({ 
                      ...localFilters, 
                      poolType: hasInfinity ? ['private', 'infinity'] : ['private'] 
                    });
                  } else if (v === 1) {
                    setLocalFilters({ 
                      ...localFilters, 
                      poolType: hasInfinity ? ['shared', 'infinity'] : ['shared'] 
                    });
                  } else {
                    setLocalFilters({ 
                      ...localFilters, 
                      poolType: [] 
                    });
                  }
                }}
              />
              {renderSliderScaleLabels([
                tr('filters.pool.any'),
                tr('details.option.poolType.shared'),
                tr('details.option.poolType.private')
              ])}
            </div>

            {/* Infinity check option */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  const hasInfinity = localFilters.poolType.includes('infinity');
                  let nextPoolTypes = [...localFilters.poolType];
                  if (hasInfinity) {
                    nextPoolTypes = nextPoolTypes.filter(x => x !== 'infinity');
                  } else {
                    if (!nextPoolTypes.includes('infinity')) {
                      nextPoolTypes.push('infinity');
                    }
                    if (!nextPoolTypes.includes('shared') && !nextPoolTypes.includes('private')) {
                      nextPoolTypes.push('shared');
                    }
                  }
                  setLocalFilters({ ...localFilters, poolType: nextPoolTypes });
                }}
                className={`pl pl-muted-option pl-interactive p-3 rounded-2xl w-full flex items-center justify-between transition cursor-pointer select-none ${
                  localFilters.poolType.includes('infinity')
                    ? 'filter-muted-choice--active'
                    : 'text-gray-655'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="text-xl">🌅</span>
                  <span className="text-xs font-semibold text-[#1E293B]">{infinityPoolLabel}</span>
                </div>
                <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${
                  localFilters.poolType.includes('infinity')
                    ? 'border-[#FF7A50] bg-[#FF7A50] text-white'
                    : 'border-[#E5E7EB] bg-white'
                }`}>
                  {localFilters.poolType.includes('infinity') && <span className="filter-muted-choice-check text-[10px] font-bold">✓</span>}
                </div>
              </button>
            </div>
          </div>

          {/* 11. View */}
          <div className={housingSectionClass}>
            <span className={sectionTitleClass}>🌅 {tr('filters.section.view')}</span>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { value: 'rice_fields', label: 'Rice fields', icon: '🌾' },
                { value: 'garden', label: 'Garden', icon: '🌴' },
                { value: 'pool', label: 'Pool', icon: '💦' },
                { value: 'ocean', label: 'Ocean', icon: '🌊' },
                { value: 'jungle', label: 'Jungle', icon: '🌿' }
              ].map(v => {
                const isActive = localFilters.viewType.includes(v.value);
                return (
                  <button
                    key={v.value}
                    type="button"
                    onClick={() => toggleViewTypeFilter(v.value)}
                    className={`pl pl-interactive p-2.5 rounded-2xl border text-center flex flex-col items-center justify-center gap-1 transition cursor-pointer select-none h-[95px] relative ${
                      isActive
                        ? 'bg-[#FF7A50]/15 border-[#FF7A50] text-[#FF7A50] font-bold shadow-sm'
                        : 'bg-white border-[#E5E7EB] text-gray-655 hover:border-[#FF7A50]'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[7px] font-extrabold z-10 animate-scale-up">✓</span>
                    )}
                    <span className="text-2xl leading-none">{v.icon}</span>
                    <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(v)}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {showRiceFieldsNotice && (
            <div
              className="fixed inset-0 z-[620] flex items-center justify-center bg-[#1E293B]/55 backdrop-blur-sm p-4 animate-fade-in"
              onClick={() => setShowRiceFieldsNotice(false)}
            >
              <div
                className="pu w-full max-w-sm overflow-hidden rounded-[28px] bg-white shadow-[0_24px_60px_-18px_rgba(28,37,33,0.45)] border border-[#E5E7EB]"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="relative">
                  <img
                    src={riceFieldColorsPopup}
                    alt={tr('filters.riceFieldsNotice.imageAlt')}
                    className="w-full h-36 object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRiceFieldsNotice(false)}
                    className="absolute top-3 right-3 w-8 h-8 rounded-full bg-white/90 text-[#1E293B] hover:text-[#FF7A50] shadow-sm flex items-center justify-center transition active:scale-90 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-5 space-y-2.5">
                  <h3 className="font-sans text-base font-extrabold text-[#1E293B] leading-tight">
                    {tr('filters.riceFieldsNotice.title')}
                  </h3>
                  <p className="text-sm font-medium text-[#475569] leading-relaxed">
                    {tr('filters.riceFieldsNotice.body')}
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowRiceFieldsNotice(false)}
                    className="pl pl-interactive mt-3 w-full rounded-2xl bg-[#FF7A50] px-4 py-3 text-sm font-extrabold text-white shadow-[0_10px_24px_rgba(255,122,80,0.22)] hover:bg-[#ff6840] transition active:scale-[0.98] cursor-pointer"
                  >
                    {tr('filters.riceFieldsNotice.confirm')}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 12. Internet speed (WiFi) */}
          <div className={housingSectionCardClass}>
            <div className="flex justify-between items-center">
              <span className={sectionTitleClass}>⚡ {tr('filters.section.internet')}</span>
              <span className="pl inline-flex text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                {localFilters.internetSpeedMin === 0 ? tr('filters.internet.any') : tr('details.mbps', { count: `${localFilters.internetSpeedMin}+` })}
              </span>
            </div>

            <div className="pt-2 relative">
              <Polzunok
                min={0}
                max={3}
                step={1}
                value={
                  localFilters.internetSpeedMin === 200 ? 3 :
                  localFilters.internetSpeedMin === 100 ? 2 :
                  localFilters.internetSpeedMin === 50 ? 1 : 0
                }
                onChange={idx => {
                  const speedMap = [0, 50, 100, 200];
                  setLocalFilters({ ...localFilters, internetSpeedMin: speedMap[idx] });
                }}
              />
              {renderSliderScaleLabels([
                tr('filters.internet.any'),
                tr('details.mbps', { count: 50 }),
                tr('details.mbps', { count: 100 }),
                tr('details.mbps', { count: '200+' })
              ])}
            </div>
          </div>

          {/* 13. Bathroom */}
          <div className={housingSectionClass}>
            <span className={sectionTitleClass}>🚿 {tr('filters.section.bathroom')}</span>
            
            <div className="grid grid-cols-3 gap-2.5">
              {[
                { value: 'hot_water', label: 'Hot water', icon: '🔥' },
                { value: 'tropical_shower', label: 'Tropical shower', icon: '🌴' },
                { value: 'double_sink', label: 'Double sink', icon: '🚰' },
                { value: 'bathtub', label: 'Bathtub', icon: '🛁' },
                { value: 'garden_view', label: 'Scenic window', icon: '🪴' },
                { value: 'sauna_hammam', label: 'Sauna / hammam', icon: '🧖' }
              ].map(opt => {
                const isActive = localFilters.bathroomOptions.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleArrayFilter('bathroomOptions', opt.value)}
                    className={`pl pl-interactive p-2.5 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer select-none relative min-h-[105px] ${
                      isActive
                        ? 'bg-[#FF7A50]/10 border-[#FF7A50] text-[#FF7A50] font-bold shadow-xs scale-102'
                        : 'bg-white border-[#E5E7EB] text-gray-500 hover:border-[#FF7A50]'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                    )}
                    <span className="text-3xl shrink-0">{opt.icon}</span>
                    <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(opt)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 7. Amenities and comfort */}
          <div className={housingSectionClass}>
            <span className={sectionTitleClass}>🛋️ {tr('filters.section.amenities')}</span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {[
                { value: 'cold_AC', label: 'Cold AC', icon: '🥶', type: 'amenity' },
                { value: 'hair_dryer', label: 'Hair dryer', icon: '💨', type: 'amenity' },
                { value: 'washing_machine', label: 'Washing machine', icon: '👕', type: 'amenity' },
                { value: 'smart_tv', label: 'Smart TV', icon: '📺', type: 'amenity' },
                { value: 'workspace', label: 'Workspace', icon: '💻', type: 'amenity' },
                { value: 'yoga', label: 'Yoga area', icon: '🧘', type: 'amenity' },
                ...roomOnlyAmenityOptions,
                { value: 'Без плесени и запаха', label: 'No mold or smell', icon: '🧼', type: 'cleanliness' },
                { value: 'Идеальная сантехника', label: 'Perfect plumbing', icon: '🚿', type: 'cleanliness' },
                { value: 'parking', label: 'Car parking', icon: '🚗', type: 'amenity' }
              ].map(item => {
                const isActive = item.type === 'cleanliness'
                  ? localFilters.cleanlinessTags.includes(item.value)
                  : localFilters.amenities.includes(item.value);
                
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => {
                      if (item.type === 'cleanliness') {
                        toggleArrayFilter('cleanlinessTags', item.value);
                      } else {
                        toggleArrayFilter('amenities', item.value);
                      }
                    }}
                    className={`pl pl-interactive p-3 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer select-none relative min-h-[90px] ${
                      isActive
                        ? 'bg-[#FF7A50]/15 border-[#FF7A50] text-[#FF7A50] font-bold shadow-sm scale-102'
                        : 'bg-white border-[#E5E7EB] text-gray-655 hover:border-[#FF7A50]'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                    )}
                    <span className="text-2xl leading-none">{item.icon}</span>
                    <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(item)}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 15. Cleaning */}
          <div className={housingSectionCardClass}>
            <div className="flex justify-between items-center">
            <span className={sectionTitleClass}>🧹 {tr('filters.section.cleaning')}</span>
              <span className="text-xs font-semibold text-[#FF7A50] bg-[#FF7A50]/10 px-2.5 py-1 rounded-lg">
                {localFilters.cleaningFrequency.includes('daily') ? tr('details.option.cleaningFrequency.daily') :
                 localFilters.cleaningFrequency.includes('3_times_week') ? tr('details.option.cleaningFrequency.3_times_week') :
                 localFilters.cleaningFrequency.includes('2_times_week') ? tr('details.option.cleaningFrequency.2_times_week') :
                 localFilters.cleaningFrequency.includes('once_week') ? tr('details.option.cleaningFrequency.once_week') : tr('filters.cleaning.none')}
              </span>
            </div>

            <div className="pt-2 relative">
              <Polzunok
                min={0}
                max={4}
                step={1}
                value={
                  localFilters.cleaningFrequency.includes('daily') ? 4 :
                  localFilters.cleaningFrequency.includes('3_times_week') ? 3 :
                  localFilters.cleaningFrequency.includes('2_times_week') ? 2 :
                  localFilters.cleaningFrequency.includes('once_week') ? 1 : 0
                }
                onChange={idx => {
                  const freqMap = ['none', 'once_week', '2_times_week', '3_times_week', 'daily'];
                  setLocalFilters({ ...localFilters, cleaningFrequency: [freqMap[idx]] });
                }}
              />
              {renderSliderScaleLabels([
                tr('filters.cleaning.none'),
                tr('filters.cleaning.onceShort'),
                tr('filters.cleaning.twoShort'),
                tr('filters.cleaning.threeShort'),
                tr('details.option.cleaningFrequency.daily')
              ])}
            </div>
          </div>

          {/* Extra options */}
          <div className={housingSectionClass}>
            <span className={sectionTitleClass}>🐾 {tr('filters.section.extraOptions')}</span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { value: 'pets_allowed', label: 'Pets allowed', icon: '🐾' },
                { value: 'quiet_location', label: 'Quiet location', icon: '🔕' },
                { value: 'all_bills_included', label: 'Bills included', icon: '⚡' },
                { value: 'airport_transfer_included', label: 'Airport transfer included', icon: '✈️' },
                { value: 'airport_transfer_paid', label: 'Paid airport transfer', icon: '🚕' },
                { value: 'breakfast_included', label: 'Breakfast included', icon: '☕' },
                { value: 'breakfast_paid', label: 'Paid breakfast', icon: '🥐' }
              ].map(opt => {
                const isActive = localFilters.extraOptions.includes(opt.value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => toggleArrayFilter('extraOptions', opt.value)}
                    className={`pl pl-interactive p-4 rounded-2xl border text-center flex flex-col items-center justify-center gap-1.5 transition cursor-pointer select-none relative overflow-hidden h-[105px] ${
                      isActive
                        ? 'bg-[#FF7A50]/15 border-[#FF7A50] text-[#FF7A50] font-bold scale-102 shadow-sm'
                        : 'bg-white border-[#E5E7EB] text-gray-655 hover:border-[#FF7A50]'
                    }`}
                  >
                    {isActive && (
                      <span className="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#FF7A50] text-white flex items-center justify-center text-[8px] font-extrabold z-10 animate-scale-up">✓</span>
                    )}
                    <span className="text-3xl leading-none">{opt.icon}</span>
                    <span className={`text-xs font-semibold leading-tight mt-1 transition-colors ${isActive ? 'text-[#FF7A50]' : 'text-[#1E293B]'}`}>{translateOption(opt)}</span>
                  </button>
                );
              })}
            </div>
          </div>
          </div>
          )}
        </div>

        {/* BOTTOM STICKY ACTION FOOTER */}
        <div className="pu-footer p-5 bg-white border-t border-[#F4F7F6] flex items-center gap-3 relative z-10 shadow-[0_-10px_35px_-10px_rgba(0,0,0,0.04)]">
          <button
            onClick={handleReset}
            className="px-5 py-3.5 rounded-2xl border border-[#E5E7EB] text-[#1E293B] text-xs font-bold hover:bg-gray-50 hover:text-rose-600 active:scale-95 transition cursor-pointer shrink-0"
            id="reset-filter"
          >
            {tr('common.reset')}
          </button>
          
          <button
            onClick={handleApply}
            className="flex-1 py-3.5 bg-[#FF7A50] hover:bg-[#E05A30] text-white rounded-2xl text-xs font-extrabold shadow-md hover:shadow-lg transition flex items-center justify-center gap-2 active:scale-95 cursor-pointer"
            id="apply-filter"
          >
            <span>{tr('filters.showAll', { count: matchingCount })}</span>
            <ArrowRight className="w-4 h-4 ml-0.5" />
          </button>
        </div>

      </div>
    </div>
  );
}

function getSelectedDayCount(checkInDate?: string, checkOutDate?: string) {
  if (!checkInDate || !checkOutDate) return 1;
  const start = new Date(`${checkInDate}T00:00:00`);
  const end = new Date(`${checkOutDate}T00:00:00`);
  const diffDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 1;
}

