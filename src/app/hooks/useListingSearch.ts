import { useEffect, useMemo, useState } from 'react';
import { MOCK_GUIDES } from '../../data';
import { BookingRequest, FilterState, Listing } from '../../types';
import { findDistrictByCoordsSync, findDistrictByMapPointSync, getDefaultDistrictCoordsSync, getListingCoords, isPointInPolygon } from '../../utils/geo';
import { isListingUnavailableForDates } from '../../utils/bookingAvailability';
import { isListingFresh } from '../../utils/listingFreshness';
import { isListingVerified } from '../../utils/listingVerification';
import {
  CLASSIFIED_CATALOG_SUBCATEGORIES,
  listingMatchesClassifiedCondition,
  listingMatchesClassifiedFulfillment,
  listingMatchesClassifiedProductType,
  listingMatchesClassifiedPublicationPeriod,
  listingMatchesClassifiedSpecialAttributes
} from '../../utils/classifiedFilters';
import {
  getListingVehicleColor,
  getListingVehicleCondition,
  getListingVehicleModel,
  getListingSellerType,
  listingHasAbs,
  listingHasInsurance,
  listingHasKeyless,
  listingHasSurfRack,
  listingOffersFreeDeliveryToAddress,
  yearMeetsMinimum
} from '../../utils/scooterFilters';
import { normalizeVehicleModelSearchQuery } from '../../utils/vehicleModelNormalizer';
import {
  MOTORCYCLE_ENGINE_DISPLACEMENT_MAX,
  MOTORCYCLE_ENGINE_DISPLACEMENT_MIN,
  MOTORCYCLE_OTHER_MODEL_PREFIX,
  motorcycleEngineMatchesRange
} from '../../config/motorcycleCatalog';
import {
  CAR_ENGINE_DISPLACEMENT_MAX,
  CAR_ENGINE_DISPLACEMENT_MIN,
  carEngineMatchesRange
} from '../../config/carCatalog';
import { listingMatchesEventAttributes } from '../../utils/eventFilters';
import { listingMatchesServiceFilters } from '../../utils/serviceFilters';
import { listingMatchesLifeAttributes, normalizeLifeSubCategory } from '../../config/lifeSpecial';
import { listingMatchesInvestmentFilters } from '../../utils/investmentFilters';

type MapPoint = { x: number; y: number };
export type SearchGuide = (typeof MOCK_GUIDES)[number];

const latLngToSvgPoint = (coords: { lat: number; lng: number }): MapPoint => ({
  x: Math.round(446.688 * coords.lng - 51241.25),
  y: Math.round(-515.132 * coords.lat - 4214.91)
});

const getListingMapPoint = (item: Listing): MapPoint => {
  const coords = getListingCoords(item);
  return latLngToSvgPoint(coords);
};

export interface ListingSearchSuggestions {
  housing: Listing[];
  transport: Listing[];
  guides: SearchGuide[];
}

interface UseListingSearchParams {
  listings: Listing[];
  bookings: BookingRequest[];
  currentL1: string;
  currentL2: string[];
  districtSearch: string[];
  customPoint: MapPoint | null;
  customRadius: number;
  customPolygon: MapPoint[] | null;
  searchTerm: string;
  filters: FilterState;
  sortBy: string;
  favoriteIds: Set<string>;
  checkInDate?: string;
  checkOutDate?: string;
}

const getSelectedDayCount = (checkInDate?: string, checkOutDate?: string) => {
  if (!checkInDate || !checkOutDate) return 1;
  const start = new Date(`${checkInDate}T00:00:00`);
  const end = new Date(`${checkOutDate}T00:00:00`);
  const diffDays = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return diffDays > 0 ? diffDays : 1;
};

const getActiveDailyPrice = (item: Listing) => (
  item.hasDropPrice && item.dropPricePerDay ? item.dropPricePerDay : item.pricePerDay
);

const getComparablePrice = (item: Listing, selectedDayCount: number) => {
  const activeDailyPrice = getActiveDailyPrice(item);
  return activeDailyPrice * selectedDayCount;
};

export const useListingSearch = ({
  listings,
  bookings,
  currentL1,
  currentL2,
  districtSearch,
  customPoint,
  customRadius,
  customPolygon,
  searchTerm,
  filters,
  sortBy,
  favoriteIds,
  checkInDate,
  checkOutDate
}: UseListingSearchParams) => {
  const [expiryRefresh, setExpiryRefresh] = useState(0);
  useEffect(() => {
    if (currentL1 !== 'afisha') return;
    const timer = window.setInterval(() => setExpiryRefresh(current => current + 1), 30000);
    return () => window.clearInterval(timer);
  }, [currentL1]);
  const selectedDayCount = getSelectedDayCount(checkInDate, checkOutDate);
  const defaultPriceMax = 30000000;
  const currentPriceCeiling = useMemo(() => {
    const categoryPrices = listings
      .filter(item => item.status === 'active' && item.category === currentL1)
      .filter(item => currentL2.length === 0 || currentL2.includes(currentL1 === 'life' ? normalizeLifeSubCategory(item.subCategory) : item.subCategory))
      .map(item => getComparablePrice(item, selectedDayCount));

    return Math.max(defaultPriceMax, selectedDayCount * 1000000, ...categoryPrices);
  }, [currentL1, currentL2, listings, selectedDayCount]);
  const effectivePriceMax = filters.priceMax === 30000000
    ? currentPriceCeiling
    : filters.priceMax;
  const normalizedSearch = useMemo(() => normalizeVehicleModelSearchQuery(searchTerm, {
    category: currentL1,
    subCategories: currentL2
  }), [currentL1, currentL2, searchTerm]);

  // Listings that pass everything set outside the filters panel (category, dates, map area, search).
  // The filters panel uses them to fit the price slider to what can actually be shown.
  const priceScopeListings = useMemo(() => listings.filter(item => {
    if (item.status !== 'active') return false;
    if (item.category !== currentL1) return false;
    if (isListingUnavailableForDates(item, bookings, checkInDate, checkOutDate)) return false;
    if (currentL2.length > 0 && !currentL2.includes(currentL1 === 'life' ? normalizeLifeSubCategory(item.subCategory) : item.subCategory)) return false;

    if (currentL1 !== 'transport') {
      if (customPolygon && customPolygon.length >= 3) {
        if (!isPointInPolygon(getListingMapPoint(item), customPolygon)) return false;
      } else if (customPoint) {
        const coord = getListingMapPoint(item);
        const dx = coord.x - customPoint.x;
        const dy = coord.y - customPoint.y;
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance > customRadius) return false;
      } else if (districtSearch.length > 0) {
        const listingCoords = getListingCoords(item);
        const listingDistrict = findDistrictByCoordsSync(listingCoords.lat, listingCoords.lng);
        if (!listingDistrict || !districtSearch.includes(listingDistrict)) return false;
      }
    }

    if (searchTerm) {
      const query = normalizedSearch.query.toLowerCase();
      const inTitle = item.title.toLowerCase().includes(query);
      const inDesc = item.description.toLowerCase().includes(query);
      const inDistrict = item.district.toLowerCase().includes(query);
      const inVehicleModel = currentL1 === 'transport' &&
        ['scooters', 'motorcycles', 'cars'].includes(item.subCategory) &&
        Boolean(normalizedSearch.modelValue) &&
        getListingVehicleModel(item) === normalizedSearch.modelValue;
      if (!inTitle && !inDesc && !inDistrict && !inVehicleModel) return false;
    }

    return true;
  }), [
    currentL1,
    currentL2,
    bookings,
    customPoint,
    customPolygon,
    customRadius,
    districtSearch,
    expiryRefresh,
    listings,
    normalizedSearch,
    searchTerm,
    checkInDate,
    checkOutDate
  ]);

  const filteredListings = useMemo(() => priceScopeListings.filter(item => {
    if (filters.favoritesOnly && !favoriteIds.has(item.id)) return false;

    if (currentL1 !== 'life' || currentL2[0] === 'life_jobs') {
      const comparablePrice = getComparablePrice(item, selectedDayCount);
      if (comparablePrice < filters.priceMin || comparablePrice > effectivePriceMax) return false;
    }

    if (currentL1 === 'transport' && ['scooters', 'motorcycles', 'cars'].includes(item.subCategory)) {
      const listingVehicleModel = getListingVehicleModel(item) || '';
      const matchesSelectedVehicleModel = filters.vehicleModel.includes(listingVehicleModel)
        || (item.subCategory === 'motorcycles'
          && filters.vehicleModel.includes('motorcycle_other')
          && listingVehicleModel.startsWith(MOTORCYCLE_OTHER_MODEL_PREFIX));
      if (filters.vehicleModel.length > 0 && !matchesSelectedVehicleModel) return false;
      if (item.subCategory === 'motorcycles' && !motorcycleEngineMatchesRange(
        item.vehicleModel || '',
        item.vehicleEngineDisplacementCc,
        filters.vehicleEngineDisplacementMin ?? MOTORCYCLE_ENGINE_DISPLACEMENT_MIN,
        filters.vehicleEngineDisplacementMax ?? MOTORCYCLE_ENGINE_DISPLACEMENT_MAX
      )) return false;
      if (item.subCategory === 'cars' && !carEngineMatchesRange(
        item.vehicleEngineDisplacementCc,
        filters.vehicleEngineDisplacementMin === MOTORCYCLE_ENGINE_DISPLACEMENT_MIN
          && filters.vehicleEngineDisplacementMax === MOTORCYCLE_ENGINE_DISPLACEMENT_MAX
          ? CAR_ENGINE_DISPLACEMENT_MIN
          : filters.vehicleEngineDisplacementMin,
        filters.vehicleEngineDisplacementMin === MOTORCYCLE_ENGINE_DISPLACEMENT_MIN
          && filters.vehicleEngineDisplacementMax === MOTORCYCLE_ENGINE_DISPLACEMENT_MAX
          ? CAR_ENGINE_DISPLACEMENT_MAX
          : filters.vehicleEngineDisplacementMax
      )) return false;
      if (filters.vehicleColor.length > 0 && !filters.vehicleColor.includes(getListingVehicleColor(item) || '')) return false;
      if (!yearMeetsMinimum(item.yearBuilt, filters.vehicleYearMin || 0)) return false;
      if (filters.vehicleCondition.length > 0 && !filters.vehicleCondition.includes(getListingVehicleCondition(item) || '')) return false;
      if (item.subCategory === 'cars') {
        if (filters.vehicleDriverOption.length > 0 && !filters.vehicleDriverOption.includes(item.vehicleDriverOption || '')) return false;
        if (filters.transmission.length > 0 && !filters.transmission.includes(item.vehicleTransmission || '')) return false;
        if (filters.vehicleFuelType.length > 0 && !filters.vehicleFuelType.includes(item.vehicleFuelType || '')) return false;
        if (filters.vehicleLuggageCapacity.length > 0 && !filters.vehicleLuggageCapacity.includes(item.vehicleLuggageCapacity || 0)) return false;
        if (filters.airbagOnly && !item.airbag) return false;
        if (filters.rearCameraOnly && !item.rearCamera) return false;
        if (filters.parkingSensorsOnly && !item.parkingSensors) return false;
        if (filters.sunroofOnly && !item.sunroof) return false;
        if (filters.leatherInteriorOnly && !item.leatherInterior) return false;
        if (filters.childSeatOnly && !item.childSeat) return false;
        if (filters.roofRackOnly && !item.roofRack) return false;
      }
      if (filters.sellerType.length > 0 && !filters.sellerType.includes(getListingSellerType(item))) return false;
      if (filters.keylessOnly && !listingHasKeyless(item)) return false;
      if (filters.absOnly && !listingHasAbs(item)) return false;
      if (filters.surfRackOnly && !listingHasSurfRack(item)) return false;
      if (filters.insuranceOnly && !listingHasInsurance(item)) return false;
      if (filters.freeDeliveryToAddressOnly && customPoint && !listingOffersFreeDeliveryToAddress(item, findDistrictByMapPointSync(customPoint) || undefined)) return false;
    }

    if (currentL1 === 'ads') {
      if (!listingMatchesClassifiedCondition(item, filters.classifiedCondition)) return false;
      if (!listingMatchesClassifiedFulfillment(item, filters.classifiedFulfillment)) return false;
      if (filters.classifiedSpecialSubCategory === item.subCategory) {
        if (!listingMatchesClassifiedProductType(item, filters.classifiedProductType)) return false;
        if (!listingMatchesClassifiedSpecialAttributes(
          item,
          filters.classifiedSpecialOptions,
          filters.classifiedSpecialNumberRanges,
          filters.classifiedSpecialText,
          filters.classifiedSpecialDateRanges,
          CLASSIFIED_CATALOG_SUBCATEGORIES.has(item.subCategory)
        )) return false;
      }
      if (!listingMatchesClassifiedPublicationPeriod(item, filters.classifiedPublishedWithin)) return false;
    }

    if (currentL1 === 'services' && !listingMatchesServiceFilters(item, filters, currentL2[0] || '')) return false;

    if (currentL1 === 'investments' && !listingMatchesInvestmentFilters(item, filters)) return false;

    if (currentL1 === 'afisha') {
      if (!listingMatchesEventAttributes(
        item,
        filters.classifiedSpecialOptions,
        currentL2[0] || '',
        filters.classifiedSpecialText
      )) return false;
    }

    if (currentL1 === 'life' && currentL2[0] && !listingMatchesLifeAttributes(
      item,
      filters.classifiedSpecialOptions,
      currentL2[0],
      filters.classifiedSpecialText
    )) return false;

    if (currentL1 === 'housing' && item.distanceToSeaMinutes !== undefined) {
      if (item.distanceToSeaMinutes < (filters.distanceToSeaMin || 0) || item.distanceToSeaMinutes > filters.distanceToSeaMax) {
        return false;
      }
    }

    if (filters.isNewOnly && !isListingFresh(item)) return false;

    if (currentL1 === 'housing' && filters.cleanlinessTags.length > 0) {
      const matchAllClean = filters.cleanlinessTags.every(tag => {
        if (tag === 'Approved') return isListingVerified(item);
        const revLabels = item.reviews ? item.reviews.flatMap(r => r.cleanlinessLabels || []) : [];
        return revLabels.includes(tag);
      });
      if (!matchAllClean) return false;
    }

    if (filters.isApprovedOnly && !isListingVerified(item)) return false;
    if (currentL1 === 'housing' && filters.hasDropPriceOnly && !item.hasDropPrice) return false;
    if (currentL1 === 'housing' && filters.interiorStyle.length > 0 && !filters.interiorStyle.includes(item.interiorStyle)) return false;
    if (currentL1 === 'housing' && filters.housingType.length > 0 && item.housingType && !filters.housingType.includes(item.housingType)) return false;
    if (currentL1 === 'housing' && filters.territoryType.length > 0 && item.territoryType && !filters.territoryType.includes(item.territoryType)) return false;
    if (currentL1 === 'housing' && filters.densityType.length > 0 && item.densityType && !filters.densityType.includes(item.densityType)) return false;
    if (currentL1 === 'housing' && filters.wallMaterial.length > 0 && item.wallMaterial && !filters.wallMaterial.includes(item.wallMaterial)) return false;
    if (currentL1 === 'housing' && filters.bedType.length > 0 && item.bedType && !filters.bedType.includes(item.bedType)) return false;
    if (currentL1 === 'housing' && filters.kitchenType.length > 0 && item.kitchenType && !filters.kitchenType.includes(item.kitchenType)) return false;

    if (currentL1 === 'housing' && filters.poolType.length > 0) {
      if (!item.poolType || item.poolType === 'none') return false;

      if (filters.poolType.includes('infinity') && item.poolType !== 'infinity') return false;

      if (filters.poolType.includes('shared')) {
        const isShared = item.poolType === 'shared' || (item.poolType === 'infinity' && item.territoryType === 'shared');
        if (!isShared) return false;
      }

      if (filters.poolType.includes('private')) {
        const isPrivate = item.poolType === 'private' || (item.poolType === 'infinity' && item.territoryType === 'private');
        if (!isPrivate) return false;
      }
    }

    if (currentL1 === 'housing' && filters.internetSpeedMin > 0 && (item.internetSpeed === undefined || item.internetSpeed < filters.internetSpeedMin)) return false;
    if (currentL1 === 'housing' && filters.bathroomType.length > 0 && item.bathroomType && !filters.bathroomType.includes(item.bathroomType)) return false;

    if (currentL1 === 'housing' && filters.bathroomOptions.length > 0) {
      const hasAllBathOpts = filters.bathroomOptions.every(opt => item.bathroomOptions && item.bathroomOptions.includes(opt));
      if (!hasAllBathOpts) return false;
    }

    if (currentL1 === 'housing' && item.roomsTotal !== undefined) {
      if (item.roomsTotal < filters.roomsMin || item.roomsTotal > filters.roomsMax) return false;
    }

    if (currentL1 === 'housing' && filters.cleaningFrequency.length > 0 && item.cleaningFrequency && !filters.cleaningFrequency.includes(item.cleaningFrequency)) return false;

    if (currentL1 === 'housing' && filters.amenities.length > 0) {
      const hasAll = filters.amenities.every(amen => item.amenities && item.amenities.includes(amen));
      if (!hasAll) return false;
    }

    if (currentL1 === 'housing' && filters.viewType.length > 0 && item.viewType && !filters.viewType.includes(item.viewType)) return false;

    return true;
  }), [
    currentL1,
    currentL2,
    customPoint,
    effectivePriceMax,
    expiryRefresh,
    favoriteIds,
    filters,
    priceScopeListings,
    selectedDayCount
  ]);

  const sortedListings = useMemo(() => [...filteredListings].sort((a, b) => {
    if (a.isPromoTurbo && !b.isPromoTurbo) return -1;
    if (!a.isPromoTurbo && b.isPromoTurbo) return 1;
    if (sortBy === 'price_asc') {
      const pa = getComparablePrice(a, selectedDayCount);
      const pb = getComparablePrice(b, selectedDayCount);
      return pa - pb;
    }
    if (sortBy === 'price_desc') {
      const pa = getComparablePrice(a, selectedDayCount);
      const pb = getComparablePrice(b, selectedDayCount);
      return pb - pa;
    }
    if (sortBy === 'rating_desc') {
      if (b.rating !== a.rating) return b.rating - a.rating;
      if (b.reviewsCount !== a.reviewsCount) return b.reviewsCount - a.reviewsCount;
      return b.viewsCount - a.viewsCount;
    }
    if (sortBy === 'distance_sea') {
      const distA = a.distanceToSeaMinutes ?? 15;
      const distB = b.distanceToSeaMinutes ?? 15;
      return distA - distB;
    }
    if (sortBy === 'distance_point') {
      const pt = customPoint ?? latLngToSvgPoint(getDefaultDistrictCoordsSync());
      const coordA = getListingMapPoint(a);
      const coordB = getListingMapPoint(b);
      const distSqrA = Math.pow(coordA.x - pt.x, 2) + Math.pow(coordA.y - pt.y, 2);
      const distSqrB = Math.pow(coordB.x - pt.x, 2) + Math.pow(coordB.y - pt.y, 2);
      return distSqrA - distSqrB;
    }
    if (sortBy === 'newest') return Number(isListingFresh(b)) - Number(isListingFresh(a));
    if (sortBy === 'approved') return Number(isListingVerified(b)) - Number(isListingVerified(a));
    if (sortBy === 'drop_price') return a.hasDropPrice ? -1 : 1;

    const pushA = a.pushedAt ? new Date(a.pushedAt).getTime() : 0;
    const pushB = b.pushedAt ? new Date(b.pushedAt).getTime() : 0;
    if (pushA !== pushB) return pushB - pushA;

    return b.viewsCount - a.viewsCount;
  }), [customPoint, filteredListings, selectedDayCount, sortBy]);

  const suggestions = useMemo<ListingSearchSuggestions | null>(() => {
    if (searchTerm.length < 2) return null;
    const normalizedSuggestionSearch = normalizeVehicleModelSearchQuery(searchTerm, {
      category: currentL1,
      subCategories: currentL2
    });
    const query = normalizedSuggestionSearch.query.toLowerCase();

    const matchedHousing = listings.filter(item =>
      item.category === 'housing' &&
      (item.title.toLowerCase().includes(query) || item.district.toLowerCase().includes(query))
    );

    const matchedTransport = listings.filter(item =>
      item.category === 'transport' &&
      (
        item.title.toLowerCase().includes(query) ||
        item.description.toLowerCase().includes(query) ||
        (
          item.subCategory === 'scooters' &&
          Boolean(normalizedSuggestionSearch.modelValue) &&
          getListingVehicleModel(item) === normalizedSuggestionSearch.modelValue
        )
      )
    );

    const matchedGuides = MOCK_GUIDES.filter(guide =>
      guide.title.toLowerCase().includes(query) || guide.description.toLowerCase().includes(query)
    );

    return {
      housing: matchedHousing.slice(0, 3),
      transport: matchedTransport.slice(0, 3),
      guides: matchedGuides.slice(0, 3)
    };
  }, [currentL1, currentL2, listings, searchTerm]);

  return {
    filteredListings,
    priceScopeListings,
    sortedListings,
    suggestions
  };
};
