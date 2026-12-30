// One parser run: collect new posts (Telegram channels, web pages) -> AI (only posts not processed yet) -> build listings ->
// upload photos (ImageKit) and listings (Firestore, status "moderation"). Progress goes to telegram_import/run,
// so the admin tab shows it whether the run happens in the API process or in a Cloud Run job.
import type { TelegramClient } from 'telegram';
import { adminDb } from '../firebaseAdmin';
import { uploadImageBufferToImageKit } from '../imageUpload/routes';
import { getSiteSchema } from './schema';
import { DEFAULT_FIRST_DAYS, collectChannel, connectTelegram, downloadPhotos, isTelegramConfigured } from './collector';
import { isDue } from './schedule';
import { collectSite, downloadPhotoUrls } from './siteCollector';
import {
  confirmEntry,
  findExistingDuplicate,
  hideExistingDuplicates,
  loadDedupeIndex,
  saveDedupeIndex,
  toEntry,
  type DedupeEntry
} from './dedupeIndex';
import {
  PROPERTY_SECTIONS,
  SECTIONS,
  buildListing,
  extractContacts,
  GeminiQuotaExhausted,
  ImportStopped,
  hasContact,
  listingIdForPost,
  mergeReposts,
  runPass1,
  runPass2,
  type Listing,
  type Pass1,
  type Pass2,
  type StopCheck,
  type TelegramPost
} from './extract';
import { locateEventVenues } from './venueLookup';
import {
  STOPPED_BY_ADMIN,
  getChannelEntries,
  getAutoApprove,
  getChannelStates,
  isStopRequested,
  loadPostKeys,
  loadPosts,
  savePass,
  savePosts,
  saveChannelState,
  saveRun,
  saveUploaded,
  type ImportProgress,
  type ImportSummary,
  type SourceProgress,
  type StoredPost,
  type UploadedEntry
} from './store';

const IMAGE_FOLDER = '/bali-base/telegram';
// Dry run: collect and Gemini work as usual, but nothing is created or deleted on the site.
const DRY_RUN = process.env.TELEGRAM_IMPORT_DRY_RUN === 'true';
const LOG_LIMIT = 300;
const LOG_FLUSH_MS = 2000;
const HEARTBEAT_MS = 60_000;
export const GEMINI_LIMIT_NOTE = 'AI daily limit reached: the rest will be processed by the next run.';

const createLogger = () => {
  const lines: string[] = [];
  let timer: NodeJS.Timeout | null = null;
  const flush = async () => {
    timer = null;
    await saveRun({ log: lines.slice(-LOG_LIMIT), heartbeatAt: new Date().toISOString() })
      .catch(error => console.error('[Parser] log write failed:', error));
  };
  const log = (line: string) => {
    const clean = line.replace(/\r/g, '').trimEnd();
    if (!clean) return;
    console.log(`[Parser] ${clean}`);
    lines.push(`${new Date().toISOString().slice(11, 19)} ${clean}`);
    if (!timer) timer = setTimeout(() => void flush(), LOG_FLUSH_MS);
  };
  return {
    log,
    flush: async () => {
      if (timer) clearTimeout(timer);
      await flush();
    }
  };
};

const setStep = (step: string) => saveRun({ step });

const emptyCreated = (): ImportSummary['created'] =>
  ({ ads: 0, services: 0, afisha: 0, life: 0, housing: 0, transport: 0, investments: 0 });

// Progress is written to the run doc at most every few seconds (and at the end of each stage).
const PROGRESS_FLUSH_MS = 3000;
const createProgress = () => {
  const progress: ImportProgress = { phase: 'collect', done: 0, total: 0, created: emptyCreated(), sources: {} };
  let last = 0;
  const save = async (force = false) => {
    if (!force && Date.now() - last < PROGRESS_FLUSH_MS) return;
    last = Date.now();
    await saveRun({ progress }).catch(error => console.error('[Parser] progress write failed:', error));
  };
  const source = (name: string): SourceProgress =>
    (progress.sources[name] ||= { collected: 0, total: 0, waiting: 0, rejected: 0, listings: 0 });
  return { progress, save, source };
};

const listingKey = (listingId: string) => listingId.replace(/^(tg|site)-/, '');
const listingIdFromUrl = (url: string) => {
  const match = url.match(/t\.me\/([^/]+)\/(\d+)/);
  return match ? `tg-${match[1]}-${match[2]}` : '';
};

/**
 * Several site listings that turned out to be one post (a repost, the same event posted by different people):
 * keep one and delete the other imported copies. An already approved (active) copy is the one that stays.
 */
const removeDuplicates = async (entries: UploadedEntry[], summary: ImportSummary, log: (line: string) => void) => {
  if (entries.length === 1) return entries[0];
  const snapshots = await Promise.all(entries.map(entry => adminDb.collection(entry.collection).doc(entry.docId).get()));
  const existing = entries.map((entry, index) => ({ entry, snapshot: snapshots[index] })).filter(item => item.snapshot.exists);
  if (!existing.length) return null;
  const keeper = existing.find(item => item.snapshot.get('status') === 'active') || existing[0];
  for (const item of existing) {
    if (item === keeper || !['telegram', 'site'].includes(item.snapshot.get('importSource'))) continue;
    if (DRY_RUN) {
      log(`[dry run] would remove duplicate ${item.entry.docId} (keep ${keeper.entry.docId})`);
      summary.removed += 1;
      continue;
    }
    try {
      await item.snapshot.ref.delete();
      summary.removed += 1;
      log(`- duplicate removed: ${item.entry.docId} (kept ${keeper.entry.docId})`);
    } catch (error: any) {
      log(`duplicate delete failed for ${item.entry.docId}: ${error.message}`);
    }
  }
  return keeper.entry;
};

type ClientGetter = () => Promise<TelegramClient>;
// Imported listings already on the site (see dedupeIndex.ts) and the sections changed by this run.
type DedupeState = { bySection: Record<string, DedupeEntry[]>; changed: Set<string>; rebuilt: boolean };

// Photos of a listing: from Telegram messages, or from the image URLs of a web page.
const listingPhotos = async (getClient: ClientGetter, listing: Listing) => (listing.photoUrls?.length
  ? downloadPhotoUrls(listing.photoUrls)
  : downloadPhotos(await getClient(), listing.photoChannel, listing.photoIds));

const uploadListings = async (
  getClient: ClientGetter,
  listings: Listing[],
  uploaded: Record<string, UploadedEntry>,
  log: (line: string) => void,
  checkStop: StopCheck,
  autoApprove: boolean,
  dedupe: DedupeState | null,
  onProgress: (done: number, summary: ImportSummary) => Promise<void>
): Promise<ImportSummary> => {
  const summary: ImportSummary = {
    created: emptyCreated(),
    reposts: 0,
    removed: 0,
    skipped: 0,
    photoErrors: 0,
    failed: 0
  };
  const remember = async (ids: string[], entry: UploadedEntry) => {
    // Most posts are already marked by earlier runs: only a new or changed mark is written.
    const changed = ids.filter(id => uploaded[id]?.docId !== entry.docId || uploaded[id]?.collection !== entry.collection);
    changed.forEach(id => { uploaded[id] = entry; });
    if (!DRY_RUN && changed.length) await saveUploaded(Object.fromEntries(changed.map(id => [listingKey(id), entry])));
  };

  for (const [index, listing] of listings.entries()) {
    await checkStop();
    await onProgress(index, summary);
    const section = listing.category as keyof ImportSummary['created'];
    const relatedIds: string[] = [listing.id, ...(listing.repostUrls || []).map(listingIdFromUrl)].filter(Boolean);
    const knownEntries = [...new Map(relatedIds.map(id => uploaded[id]).filter(Boolean)
      .map(entry => [`${entry.collection}/${entry.docId}`, entry])).values()];
    if (knownEntries.length) {
      const keeper = await removeDuplicates(knownEntries, summary, log);
      if (!keeper) continue;
      if (!uploaded[listing.id]) {
        // The same post was published again: keep one listing and lift it as fresh.
        if (!DRY_RUN) {
          // update() fails on a deleted listing; set() with merge would recreate it as an empty document.
          await adminDb.collection(keeper.collection).doc(keeper.docId)
            .update({ pushedAt: listing.createdAt })
            .catch(error => log(`repost update failed for ${keeper.docId}: ${error.message}`));
        }
        summary.reposts += 1;
      } else if (knownEntries.length === 1) {
        summary.skipped += 1;
      }
      await remember(relatedIds, keeper);
      continue;
    }

    // Same collections as listings created on the site: housing and investments, transport, services, market.
    const collection = section === 'housing' || section === 'investments' ? 'housing_for_rent_listing'
      : section === 'transport' ? 'transport_for_rent'
        : section === 'services' ? 'services' : 'market';
    const reference = adminDb.collection(collection).doc(listing.id);
    const entry: UploadedEntry = { collection, docId: listing.id, uploadedAt: new Date().toISOString() };
    try {
      if ((await reference.get()).exists) {
        summary.skipped += 1;
        await remember(relatedIds, entry);
        continue;
      }
      // The same offer already on the site from an earlier post (same contact, similar text, same topic):
      // nothing new is written, the listing on the site is lifted as fresh instead.
      const twin = dedupe ? findExistingDuplicate(dedupe.bySection, listing) : null;
      if (twin) {
        if (await confirmEntry(dedupe!.bySection, twin)) {
          if (!DRY_RUN && listing.createdAt > String(twin.createdAt || '')) {
            await adminDb.collection(twin.collection).doc(twin.id)
              .set({ pushedAt: listing.createdAt }, { merge: true })
              .catch(error => log(`repost update failed for ${twin.id}: ${error.message}`));
          }
          await remember(relatedIds, { collection: twin.collection, docId: twin.id, uploadedAt: new Date().toISOString() });
          summary.reposts += 1;
          log(`= ${section}: ${listing.title} is a duplicate of ${twin.id}, not created`);
          continue;
        }
        dedupe!.changed.add(section);
      }
      if (DRY_RUN) {
        const photos = await listingPhotos(getClient, listing).catch(() => []);
        log(`[dry run] would create ${section}: ${listing.title} (${photos.length} photos downloaded)`);
        summary.created[section] += 1;
        continue;
      }
      const images: string[] = [];
      try {
        for (const photo of await listingPhotos(getClient, listing)) {
          try {
            images.push(await uploadImageBufferToImageKit(photo.buffer, `${listing.photoChannel}_${photo.id}.jpg`, IMAGE_FOLDER));
          } catch (error: any) {
            summary.photoErrors += 1;
            log(`photo ${listing.photoChannel}/${photo.id}: ${error.message}`);
          }
        }
      } catch (error: any) {
        summary.photoErrors += listing.photoUrls?.length || listing.photoIds.length;
        log(`photos of ${listing.id}: ${error.message}`);
      }
      if ((section === 'ads' || (PROPERTY_SECTIONS as readonly string[]).includes(section)) && !images.length) {
        log(`skip ${listing.id}: no photo could be downloaded`);
        summary.failed += 1;
        continue;
      }
      const { photoIds: _photoIds, photoChannel: _photoChannel, photoUrls: _photoUrls, venueQuery: _venueQuery, ...doc } = listing;
      await reference.create(JSON.parse(JSON.stringify({
        ...doc,
        ...(autoApprove ? { status: 'active', isApproved: true, approvedAt: new Date().toISOString() } : {}),
        images,
        pushedAt: listing.createdAt,
        importedAt: new Date().toISOString()
      })));
      await remember(relatedIds, entry);
      if (dedupe) {
        dedupe.bySection[section] = [...(dedupe.bySection[section] || []),
          toEntry(collection, listing.id, { ...listing, status: autoApprove ? 'active' : listing.status })];
        dedupe.changed.add(section);
      }
      summary.created[section] += 1;
      log(`+ ${section}${autoApprove ? ' (published)' : ''}: ${listing.title} (${images.length} photos)`);
    } catch (error: any) {
      summary.failed += 1;
      log(`upload failed for ${listing.id}: ${error.message}`);
    }
  }
  return summary;
};

// Asked before every listing and AI batch, so Firestore is read at most once in STOP_CHECK_MS.
const STOP_CHECK_MS = 5000;
let stopCheckedAt = 0;
const checkStop: StopCheck = async () => {
  if (Date.now() - stopCheckedAt < STOP_CHECK_MS) return;
  stopCheckedAt = Date.now();
  if (await isStopRequested()) throw new ImportStopped(STOPPED_BY_ADMIN);
};

// Posts of several sources taken in turns (a, b, c, a, b, c ...), so when the free AI quota runs out
// every source got its share and the next run continues with the rest.
const interleaveBySource = (posts: TelegramPost[]) => {
  const queues = new Map<string, TelegramPost[]>();
  posts.forEach(post => queues.set(post.channel, [...(queues.get(post.channel) || []), post]));
  const result: TelegramPost[] = [];
  const lists = [...queues.values()];
  for (let index = 0; result.length < posts.length; index += 1) {
    lists.forEach(list => { if (list[index]) result.push(list[index]); });
  }
  return result;
};

const sameText = (text: string) => text.toLowerCase().replace(/\s+/g, ' ').trim();

export const runImport = async ({ onlyDue = false }: { onlyDue?: boolean } = {}) => {
  const { log, flush } = createLogger();
  const { progress, save: saveProgress, source } = createProgress();
  let client: TelegramClient | null = null;
  // Telegram is connected only when a Telegram source or photo actually needs it.
  const getClient: ClientGetter = async () => {
    if (!client) client = await connectTelegram();
    return client;
  };
  // The run is alive while it writes heartbeatAt; the admin tab and the lock rely on it.
  const heartbeat = setInterval(() => void saveRun({ heartbeatAt: new Date().toISOString() }).catch(() => undefined), HEARTBEAT_MS);
  try {
    // Only sources checked in the admin tab are used; the others and their posts are left untouched.
    const channels = (await getChannelEntries()).filter(entry => entry.enabled !== false);
    if (!channels.length) throw new Error('Check at least one source to update.');
    const enabledNames = new Set(channels.map(entry => entry.name));
    const states = await getChannelStates();
    // The scheduled run reads only the sources whose turn has come; posts collected earlier are still processed.
    const toCollect = onlyDue ? channels.filter(entry => isDue(entry, states[entry.name])) : channels;
    channels.forEach(entry => source(entry.name));
    progress.total = toCollect.length;
    await saveProgress(true);
    log(onlyDue
      ? `scheduled run: ${toCollect.length} of ${channels.length} sources are due`
      : `manual run: ${channels.length} sources`);

    await setStep('collect');
    const telegramReady = isTelegramConfigured();
    for (const [index, entry] of toCollect.entries()) {
      await checkStop();
      progress.done = index;
      await saveProgress();
      const { name, days } = entry;
      const previous = states[name] || { lastId: 0, posts: 0 };
      try {
        if (entry.type === 'site') {
          const posts = await collectSite(name, entry.url || '', days || DEFAULT_FIRST_DAYS, await loadPostKeys(name), log);
          if (posts.length) await savePosts(posts);
          source(name).collected = posts.length;
          await saveChannelState(name, { lastId: 0, posts: previous.posts + posts.length, scannedAt: new Date().toISOString() });
        } else {
          if (!telegramReady) {
            log(`@${name}: skipped, Telegram keys are not set on the server`);
            continue;
          }
          const { posts, lastId } = await collectChannel(await getClient(), name, previous.lastId, days || DEFAULT_FIRST_DAYS, log);
          if (posts.length) await savePosts(posts);
          source(name).collected = posts.length;
          await saveChannelState(name, { lastId, posts: previous.posts + posts.length, scannedAt: new Date().toISOString() });
        }
      } catch (error: any) {
        if (error instanceof ImportStopped) throw error;
        // One broken source (site down, channel renamed) does not stop the others.
        log(`${entry.type === 'site' ? entry.url : `@${name}`}: ${error.message}`);
      }
    }

    await setStep('extract');
    const stored = await loadPosts([...enabledNames]);
    const contactsByKey = new Map(stored.map(item => [item.post.key, extractContacts(item.post)]));
    const pass1: Record<string, Pass1> = {};
    const pass2: Record<string, Pass2> = {};
    stored.forEach(item => {
      if (item.pass1) pass1[item.post.key] = item.pass1;
      if (item.pass2) pass2[item.post.key] = item.pass2;
    });

    // Answers that used a market group name instead of a subcategory id are asked again.
    const schema = getSiteSchema();
    const adsIds = new Set(schema.ads.subcategories.map(item => item.id));
    const groupIds = new Set(schema.ads.subcategories.map(item => item.group).filter(id => !adsIds.has(id)));
    // Rentals and property sales were rejected before these sections existed: they are sorted again.
    const NOW_SECTIONS = new Set(['real_estate', 'vehicle_rent']);
    for (const [key, value] of Object.entries(pass1)) {
      if ((value.section === 'ads' && groupIds.has(value.subCategory))
        || (value.section === 'reject' && NOW_SECTIONS.has(value.reject_reason))) {
        delete pass1[key];
        delete pass2[key];
      }
    }

    // Posts decided without the model: no text, no contact, or the same text as a post already answered
    // (reposts are frequent in chats; their answers are copied instead of asking the AI again).
    const answeredByText = new Map<string, string>();
    stored.forEach(({ post }) => {
      if (pass1[post.key]) answeredByText.set(sameText(post.text), post.key);
    });
    const quick: Record<string, Pass1> = {};
    const copied2: Record<string, Pass2> = {};
    for (const { post } of stored) {
      if (pass1[post.key]) continue;
      const twin = answeredByText.get(sameText(post.text));
      if (post.text.trim().length < 15) quick[post.key] = { section: 'reject', reject_reason: 'no_text' };
      else if (!hasContact(contactsByKey.get(post.key)!)) quick[post.key] = { section: 'reject', reject_reason: 'no_contact' };
      else if (twin) {
        quick[post.key] = pass1[twin];
        if (pass2[twin]) copied2[post.key] = pass2[twin];
      }
    }
    if (Object.keys(quick).length) {
      await savePass('pass1', quick);
      Object.assign(pass1, quick);
    }
    if (Object.keys(copied2).length) {
      await savePass('pass2', copied2);
      Object.assign(pass2, copied2);
    }

    // Only posts of current sources within each source's period go to the AI.
    const periodStart = new Map(channels.map(({ name, days }) => [name, Date.now() - (days || DEFAULT_FIRST_DAYS) * 86_400_000]));
    const inPeriod = (post: TelegramPost) => Date.parse(post.date) >= (periodStart.get(post.channel) ?? Infinity);

    // Numbers of every source from the buffer and the answers so far.
    const uploadedKeys = new Set(stored.filter(item => item.uploaded).map(item => item.post.key));
    const countSources = (items: StoredPost[]) => {
      Object.values(progress.sources).forEach(item => Object.assign(item, { total: 0, waiting: 0, rejected: 0, listings: 0 }));
      for (const { post } of items) {
        const item = source(post.channel);
        const answer = pass1[post.key];
        item.total += 1;
        if (uploadedKeys.has(post.key)) item.listings += 1;
        else if (answer?.section === 'reject') item.rejected += 1;
        else if (inPeriod(post) && (!answer || ((SECTIONS as readonly string[]).includes(answer.section) && !pass2[post.key]))) {
          item.waiting += 1;
        }
      }
    };
    const startPhase = async (phase: ImportProgress['phase'], total: number) => {
      countSources(stored);
      Object.assign(progress, { phase, done: 0, total });
      await saveProgress(true);
    };

    let quotaHit = false;
    try {
      const todo1 = interleaveBySource(stored.map(item => item.post).filter(post => !pass1[post.key] && inPeriod(post)));
      log(`posts: ${stored.length}, pass 1 to do: ${todo1.length}`);
      if (todo1.length) {
        await startPhase('pass1', todo1.length);
        await runPass1(todo1, async batch => {
          await savePass('pass1', batch);
          Object.assign(pass1, batch);
          progress.done += Object.keys(batch).length;
          countSources(stored);
          await saveProgress();
        }, log, checkStop);
      }
      const todo2 = interleaveBySource(stored.map(item => item.post)
        .filter(post => inPeriod(post) && pass1[post.key] && !pass2[post.key]
          && (SECTIONS as readonly string[]).includes(pass1[post.key].section)))
        .map(post => ({ ...post, section: pass1[post.key].section, subCategory: pass1[post.key].subCategory || '' }));
      log(`pass 2 to do: ${todo2.length}`);
      if (todo2.length) {
        await startPhase('pass2', todo2.length);
        await runPass2(todo2, async batch => {
          await savePass('pass2', batch);
          Object.assign(pass2, batch);
          progress.done += Object.keys(batch).length;
          countSources(stored);
          await saveProgress();
        }, log, checkStop);
      }
    } catch (error) {
      if (!(error instanceof GeminiQuotaExhausted)) throw error;
      // Answers so far are saved; the rest is processed by the next run (the quotas reset daily).
      quotaHit = true;
      log('AI daily limit reached on all providers: uploading what is ready, the rest continues on the next run.');
    }

    const bySection: Record<string, Listing[]> = Object.fromEntries(SECTIONS.map(section => [section, []]));
    const reasons: Record<string, number> = {};
    for (const { post } of stored) {
      // A post sorted into a section but still without its fields waits for the next run.
      if (!pass1[post.key] || !periodStart.has(post.channel)) continue;
      if ((SECTIONS as readonly string[]).includes(pass1[post.key].section) && !pass2[post.key]) continue;
      const { listing, reason } = buildListing(post, contactsByKey.get(post.key)!, pass1[post.key], pass2[post.key] || {});
      if (listing) bySection[listing.category].push(listing);
      else if (reason) reasons[reason] = (reasons[reason] || 0) + 1;
    }
    const listings = SECTIONS.flatMap(section => mergeReposts(bySection[section]));
    log(`${SECTIONS.map(section => `${section}: ${listings.filter(item => item.category === section).length}`).join(', ')}; rejected ${JSON.stringify(reasons)}`);

    await setStep('upload');
    const uploaded: Record<string, UploadedEntry> = {};
    stored.forEach(item => {
      if (item.uploaded) uploaded[listingIdForPost(item.post)] = item.uploaded;
    });
    await locateEventVenues(listings.filter(listing => !uploaded[listing.id]), log, checkStop);
    const autoApprove = await getAutoApprove();
    if (autoApprove) log('auto-approve is on: new listings are published without moderation');
    const dedupe: DedupeState | null = await loadDedupeIndex(log)
      .then(index => ({ ...index, changed: new Set<string>() }))
      .catch(error => {
        log(`duplicate index not loaded, new listings are checked only against this run: ${error.message}`);
        return null;
      });
    await startPhase('upload', listings.length);
    const summary = await uploadListings(getClient, listings, uploaded, log, checkStop, autoApprove, dedupe, async (done, current) => {
      progress.done = done;
      progress.created = current.created;
      await saveProgress();
    });
    // Duplicates already on the site (from earlier runs, before this rule) are hidden right after the upload.
    if (dedupe) {
      try {
        const { hidden, changed } = await hideExistingDuplicates(dedupe.bySection, DRY_RUN, log);
        summary.removed += hidden;
        changed.forEach(section => dedupe.changed.add(section));
        if (!DRY_RUN) await saveDedupeIndex(dedupe.bySection, dedupe.rebuilt ? SECTIONS : dedupe.changed, dedupe.rebuilt);
      } catch (error: any) {
        log(`duplicate check of the site failed: ${error.message}`);
      }
    }
    // Listings now in the base, per source.
    stored.forEach(item => {
      if (uploaded[listingIdForPost(item.post)]) uploadedKeys.add(item.post.key);
    });
    countSources(stored);
    Object.assign(progress, { done: listings.length, created: summary.created });
    await saveProgress(true);
    log(`done: ${JSON.stringify(summary)}`);
    await flush();
    await saveRun({
      running: false,
      step: '',
      ok: true,
      error: quotaHit ? GEMINI_LIMIT_NOTE : '',
      summary,
      finishedAt: new Date().toISOString()
    });
    return summary;
  } catch (error: any) {
    const stopped = error instanceof ImportStopped;
    log(stopped ? 'stopped by admin' : `error: ${error.message}`);
    await flush();
    await saveProgress(true);
    await saveRun({ running: false, step: '', ok: false, error: error.message, finishedAt: new Date().toISOString() });
    if (!stopped) throw error;
    return null;
  } finally {
    clearInterval(heartbeat);
    await (client as TelegramClient | null)?.disconnect().catch(() => undefined);
  }
};
