import { initializeApp } from 'firebase/app';
import {
  getToken as getAppCheckToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck
} from 'firebase/app-check';
import { getAuth } from 'firebase/auth';
import { 
  initializeFirestore, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  addDoc, 
  updateDoc, 
  deleteDoc, 
  collection, 
  query, 
  where,
  getDocFromServer,
  getDocsFromServer,
  persistentLocalCache,
  type Query
} from 'firebase/firestore';
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import firebaseConfig from './config/firebaseConfig';
import { listingWritesAfter, loadListingSnapshot, rememberListingWrite, type ListingSnapshot } from './utils/listingSnapshot';

// Initialize Firebase
const app = initializeApp(firebaseConfig);
const appCheckSiteKey = String((import.meta as any).env?.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY || '').trim();

if ((import.meta as any).env?.DEV && appCheckSiteKey) {
  (globalThis as any).FIREBASE_APPCHECK_DEBUG_TOKEN = true;
}

export const appCheck: AppCheck | null = appCheckSiteKey
  ? initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true
    })
  : null;

export const getCurrentAppCheckToken = async () => {
  if (!appCheck) return '';
  return (await getAppCheckToken(appCheck, false)).token;
};

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({})
}, (firebaseConfig as any).firestoreDatabaseId); /* CRITICAL: The app will break without this line */
export const auth = getAuth();
export const storage = getStorage(app);
export const LISTINGS_COLLECTION = 'housing_for_rent_listing';
export const TRANSPORT_FOR_RENT_COLLECTION = 'transport_for_rent';
export const SERVICES_COLLECTION = 'services';
export const MARKET_COLLECTION = 'market';
// New collections start in moderation: owners can only create or edit them as 'moderation',
// and only an admin moves a listing to 'active' (release). See firestore.rules.
export const MODERATED_COLLECTIONS = [SERVICES_COLLECTION, MARKET_COLLECTION];
const LISTING_COLLECTIONS = [LISTINGS_COLLECTION, TRANSPORT_FOR_RENT_COLLECTION, ...MODERATED_COLLECTIONS];

// Test connection on boot as mandated in guidelines
export async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error: any) {
    if (error instanceof Error) {
      if (error.message.includes('the client is offline') || error.message.includes('unavailable') || error.message.includes('permissions') || (error as any).code === 'unavailable') {
        console.warn("Firestore is operating in offline mode. Local persistent caching is active.");
      }
    }
  }
}

// Error handling types and function as mandated in guidelines
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  if (error instanceof Error) throw error;
  throw new Error(errInfo.error);
}

// CRUD wrappers with built-in error handling
export async function getDocument<T = any>(path: string, docId: string): Promise<T | null> {
  try {
    const docRef = doc(db, path, docId);
    const snapshot = await getDoc(docRef);
    if (snapshot.exists()) {
      return { id: snapshot.id, ...snapshot.data() } as unknown as T;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `${path}/${docId}`);
    return null;
  }
}

export async function getCollection<T = any>(path: string): Promise<T[]> {
  try {
    const colRef = collection(db, path);
    let snapshot;
    try {
      snapshot = await getDocsFromServer(colRef);
    } catch (serverErr) {
      console.warn(`Failed to fetch ${path} from server, falling back to local cache`, serverErr);
      snapshot = await getDocs(colRef);
    }
    return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as unknown as T[];
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return [];
  }
}

export function cleanUndefined(obj: any): any {
  if (obj === null || obj === undefined) return null;
  if (Array.isArray(obj)) {
    return obj.map(item => cleanUndefined(item));
  }
  if (typeof obj === 'object') {
    // If it's a specific class like Date, we don't want to convert it to a plain object
    if (obj instanceof Date) {
      return obj;
    }
    const cleaned: any = {};
    for (const key of Object.keys(obj)) {
      if (obj[key] !== undefined) {
        cleaned[key] = cleanUndefined(obj[key]);
      }
    }
    return cleaned;
  }
  return obj;
}

const LISTING_COORDINATE_FIELDS = [
  'coords',
  'coordinates',
  'location',
  'lat',
  'lng',
  'lon',
  'latitude',
  'longitude',
  'nearbySpotsOrigin'
];

const readFiniteNumber = (value: unknown): number | undefined => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
};

const readLatLng = (value: any): { lat: number; lng: number } | undefined => {
  if (!value || typeof value !== 'object') return undefined;

  const lat = readFiniteNumber(value.lat ?? value.latitude ?? value._lat);
  const lng = readFiniteNumber(value.lng ?? value.lon ?? value.longitude ?? value._long);
  if (lat === undefined || lng === undefined) return undefined;

  return { lat, lng };
};

const hasOwn = (value: Record<string, any>, key: string) =>
  Object.prototype.hasOwnProperty.call(value, key);

export function hasLegacyListingCoordinates(data: any): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  return LISTING_COORDINATE_FIELDS.some(field => hasOwn(data, field));
}

export function sanitizeListingForFirestore<T = any>(data: T): T {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return data;

  const listing = { ...(data as Record<string, any>) };
  const locationCoords =
    readLatLng(listing.locationCoords) ||
    readLatLng(listing.coords) ||
    readLatLng(listing.coordinates) ||
    readLatLng(listing.location) ||
    (() => {
      const lat = readFiniteNumber(listing.lat ?? listing.latitude);
      const lng = readFiniteNumber(listing.lng ?? listing.lon ?? listing.longitude);
      return lat !== undefined && lng !== undefined ? { lat, lng } : undefined;
    })();

  LISTING_COORDINATE_FIELDS.forEach(field => {
    delete listing[field];
  });

  if (locationCoords) {
    listing.locationCoords = locationCoords;
  } else {
    delete listing.locationCoords;
  }

  return listing as T;
}

export async function setDocument<T = any>(path: string, docId: string, data: any): Promise<void> {
  try {
    const docRef = doc(db, path, docId);
    const dataForWrite = LISTING_COLLECTIONS.includes(path) ? sanitizeListingForFirestore(data) : data;
    const sanitizedData = cleanUndefined(dataForWrite);
    await setDoc(docRef, sanitizedData);
    if (LISTING_COLLECTIONS.includes(path)) rememberListingWrite(path, docId);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `${path}/${docId}`);
  }
}

export async function addDocument<T = any>(path: string, data: any): Promise<string> {
  try {
    const docRef = collection(db, path);
    const dataForWrite = LISTING_COLLECTIONS.includes(path) ? sanitizeListingForFirestore(data) : data;
    const sanitizedData = cleanUndefined(dataForWrite);
    const addedDoc = await addDoc(docRef, sanitizedData);
    if (LISTING_COLLECTIONS.includes(path)) rememberListingWrite(path, addedDoc.id);
    return addedDoc.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    throw err;
  }
}

export async function updateDocument(path: string, docId: string, data: any): Promise<void> {
  try {
    const docRef = doc(db, path, docId);
    const dataForWrite = LISTING_COLLECTIONS.includes(path) ? sanitizeListingForFirestore(data) : data;
    const sanitizedData = cleanUndefined(dataForWrite);
    await updateDoc(docRef, sanitizedData);
    if (LISTING_COLLECTIONS.includes(path)) rememberListingWrite(path, docId);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `${path}/${docId}`);
  }
}

export async function deleteDocument(path: string, docId: string): Promise<void> {
  try {
    const docRef = doc(db, path, docId);
    await deleteDoc(docRef);
    if (LISTING_COLLECTIONS.includes(path)) rememberListingWrite(path, docId);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `${path}/${docId}`);
  }
}

type FirebaseSyncUser = {
  uid: string;
  email?: string | null;
  emailVerified?: boolean;
  isAdmin?: boolean;
};

const isAdminSyncUser = (user: FirebaseSyncUser) => user.isAdmin === true;

const getBookingsForUser = async (user?: FirebaseSyncUser) => {
  if (!user) return [];
  if (isAdminSyncUser(user)) return getCollection('bookings');

  const bookingsRef = collection(db, 'bookings');
  const snapshots = await Promise.all([
    getDocsFromServer(query(bookingsRef, where('guestId', '==', user.uid))),
    getDocsFromServer(query(bookingsRef, where('listingOwnerId', '==', user.uid)))
  ]);
  const bookings = new Map<string, any>();
  snapshots.forEach(snapshot => {
    snapshot.docs.forEach(booking => bookings.set(booking.id, { id: booking.id, ...booking.data() }));
  });
  return Array.from(bookings.values());
};

const getDocsFromServerOrCache = async (listingsQuery: Query) => {
  try {
    return await getDocsFromServer(listingsQuery);
  } catch (serverErr) {
    console.warn('Failed to fetch listings from server, falling back to local cache', serverErr);
    return getDocs(listingsQuery);
  }
};

// Admins load everything; everyone else loads active listings plus their own in any status,
// so drafts, moderation queues and bulk imports are not downloaded by every visitor.
// Active listings come from the snapshot when there is one; what it may not have yet is read directly.
const getListingsForUser = async (collectionPath: string, user: FirebaseSyncUser | undefined, snapshot: ListingSnapshot | null) => {
  const isAdminUser = Boolean(user && isAdminSyncUser(user));
  const listingsRef = collection(db, collectionPath);
  if (snapshot) {
    const listings = new Map<string, any>((snapshot.collections[collectionPath] || []).map(listing => [listing.id, listing]));
    const [own, changed] = await Promise.all([
      user ? getDocsFromServerOrCache(isAdminUser
        ? query(listingsRef, where('status', '!=', 'active'))
        : query(listingsRef, where('ownerId', '==', user.uid))) : null,
      Promise.all(listingWritesAfter(collectionPath, snapshot.builtAt).map(async id => ({
        id,
        // A failed read keeps the listing as the snapshot has it.
        listing: await getDocFromServer(doc(listingsRef, id)).catch(() => null)
      })))
    ]);
    own?.docs.forEach(listing => listings.set(listing.id, { id: listing.id, ...listing.data() }));
    changed.forEach(({ id, listing }) => {
      if (listing?.exists()) listings.set(id, { id, ...listing.data() });
      else if (listing) listings.delete(id);
    });
    return Array.from(listings.values());
  }
  if (isAdminUser) return getCollection(collectionPath);

  const snapshots = await Promise.all([
    getDocsFromServerOrCache(query(listingsRef, where('status', '==', 'active'))),
    ...(user ? [getDocsFromServerOrCache(query(listingsRef, where('ownerId', '==', user.uid)))] : [])
  ]);
  const listings = new Map<string, any>();
  snapshots.forEach(snapshot => {
    snapshot.docs.forEach(listing => listings.set(listing.id, { id: listing.id, ...listing.data() }));
  });
  return Array.from(listings.values());
};

// Telegram posts have no images, reviews, subCategory or district. The site's screens expect them,
// so fill safe defaults on read. Stored values are kept as they are.
function normalizeModeratedListing(listing: any) {
  const category = listing.category === 'market' ? 'ads' : listing.category;
  return {
    ...listing,
    category,
    subCategory: listing.subCategory ?? '',
    district: listing.district ?? '',
    ownerId: listing.ownerId ?? '',
    ownerName: listing.ownerName ?? '',
    price: listing.price ?? 0,
    rating: listing.rating ?? 0,
    reviewsCount: listing.reviewsCount ?? 0,
    isApproved: listing.isApproved ?? false,
    isVerified: listing.isVerified ?? false,
    createdAt: listing.createdAt ?? listing.postedAt ?? '',
    images: Array.isArray(listing.images) ? listing.images : [],
    reviews: Array.isArray(listing.reviews) ? listing.reviews : [],
    nearbySpots: Array.isArray(listing.nearbySpots) ? listing.nearbySpots : [],
    description: listing.description ?? '',
    title: listing.title ?? ''
  };
}

// Housing and transport: only the fields the screens read without a check. No price default here,
// because the housing normalizer falls back from an absent price to other fields.
function fillRequiredListingFields(listing: any) {
  return {
    ...listing,
    subCategory: listing.subCategory ?? '',
    district: listing.district ?? '',
    ownerId: listing.ownerId ?? '',
    ownerName: listing.ownerName ?? '',
    rating: listing.rating ?? 0,
    reviewsCount: listing.reviewsCount ?? 0,
    images: Array.isArray(listing.images) ? listing.images : [],
    description: listing.description ?? '',
    title: listing.title ?? ''
  };
}

export async function syncWithFirebase(user?: FirebaseSyncUser): Promise<{ listings: any[], bookings: any[] }> {
  const snapshot = await loadListingSnapshot(db, Boolean(user && isAdminSyncUser(user)));
  const firebaseListingsByCollection = await Promise.all(
    LISTING_COLLECTIONS.map(async collectionPath => {
      try {
        // A document without a category is a leftover of a partial write, not a listing.
        const listings = (await getListingsForUser(collectionPath, user, snapshot)).filter(listing => listing.category);
        return {
          collectionPath,
          listings: MODERATED_COLLECTIONS.includes(collectionPath)
            ? listings.map(listing => normalizeModeratedListing(listing))
            : listings.map(listing => fillRequiredListingFields(listing))
        };
      } catch (error) {
        console.warn(`Failed to fetch ${collectionPath}; continuing with other listing collections`, error);
        return {
          collectionPath,
          listings: []
        };
      }
    })
  );
  let firebaseListings = firebaseListingsByCollection.flatMap(item => item.listings);
  const firebaseBookings = await getBookingsForUser(user);

  for (const item of firebaseListingsByCollection) {
    const listingsWithLegacyCoordinates = item.listings.filter(listing =>
      listing?.id && hasLegacyListingCoordinates(listing)
    );
    if (listingsWithLegacyCoordinates.length > 0) {
      console.log(`Sanitizing listing coordinates in Firestore: ${listingsWithLegacyCoordinates.length}`);
      for (const listing of listingsWithLegacyCoordinates) {
        await setDocument(item.collectionPath, listing.id, listing);
      }
    }
  }
  firebaseListings = firebaseListings.map(listing => sanitizeListingForFirestore(listing));

  return {
    listings: firebaseListings,
    bookings: firebaseBookings
  };
}

export async function uploadFileToStorage(file: File | Blob, path: string): Promise<string> {
  const storageRef = ref(storage, path);
  const snapshot = await uploadBytes(storageRef, file);
  return await getDownloadURL(snapshot.ref);
}

export async function getDailyAuthImageUrl(): Promise<string | null> {
  const imageNumbers = Array.from({ length: 43 }, (_, index) => index + 1)
    .filter(imageNumber => imageNumber !== 2 && imageNumber !== 37);
  const todayKey = new Date().toISOString().slice(0, 10);
  const daySeed = Array.from(todayKey).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const dailyImageNumber = imageNumbers[daySeed % imageNumbers.length];

  return `/assets/images/auth/${dailyImageNumber}.webp`;
}

