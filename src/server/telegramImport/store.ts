// Firestore storage of the Telegram import, so it runs the same on the owner's computer and on Cloud Run:
//   telegram_import/config  { channels: [{ name, type, url, days, everyDays, enabled }], autoApprove }
//                           days = period of the first scan, everyDays = how often the scheduled run updates it
//   telegram_import/state   { channels: { name: { lastId, posts } } }
//   telegram_import/run     current or last run: { running, step, startedAt, finishedAt, ok, error, summary, log }
//   telegram_posts/{channel}-{messageId}  { post, pass1, pass2, uploaded }
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '../firebaseAdmin';
import type { Pass1, Pass2, TelegramPost } from './extract';

const IMPORT = adminDb.collection('telegram_import');
const POSTS = adminDb.collection('telegram_posts');
const BATCH_LIMIT = 400;

// A parser source: a Telegram channel (name = username) or a web page (name = site_..., url = the page).
export type { ParserSourceType as SourceType, ParserSourceEntry as ChannelEntry } from '../../utils/parserSources';
import { isRunAlive, type ParserSourceEntry as ChannelEntry } from '../../utils/parserSources';
export type { ParserSourceState as ChannelState } from '../../utils/parserSources';
import type { ParserSourceState as ChannelState } from '../../utils/parserSources';
export type UploadedEntry = { collection: string; docId: string; uploadedAt: string };
export type StoredPost = { post: TelegramPost; pass1?: Pass1; pass2?: Pass2; uploaded?: UploadedEntry };
export type ImportSummary = {
  created: Record<'ads' | 'services' | 'afisha' | 'life' | 'housing' | 'transport' | 'investments', number>;
  reposts: number;
  removed: number;
  skipped: number;
  photoErrors: number;
  failed: number;
};
// Live progress of a run, kept after it ends: the admin tab shows the stage and the numbers of every source.
export type SourceProgress = {
  collected: number; // new posts downloaded by this run
  total: number; // posts of the source kept in the buffer (telegram_posts)
  waiting: number; // posts still waiting for the AI
  rejected: number; // posts the AI found not to be listings
  listings: number; // posts that already became listings
};
export type ImportProgress = {
  phase: 'collect' | 'pass1' | 'pass2' | 'upload';
  done: number;
  total: number;
  created: ImportSummary['created'];
  sources: Record<string, SourceProgress>;
};
export type ImportRun = {
  running: boolean;
  step: string;
  startedAt: string;
  heartbeatAt?: string;
  cancelRequested?: boolean;
  // manual: the admin button, every checked source; scheduled: only the sources whose turn has come.
  mode?: 'manual' | 'scheduled';
  // Set by the Update button on the live site: the watcher on the owner's computer starts the import.
  requestedAt?: string;
  finishedAt?: string;
  ok?: boolean;
  error?: string;
  summary?: ImportSummary;
  progress?: ImportProgress;
  log: string[];
};

export const STOPPED_BY_ADMIN = 'Stopped by admin';

// Firestore rejects undefined values; Gemini answers and Telegram data may contain them.
const clean = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const writeInBatches = async (entries: Array<[FirebaseFirestore.DocumentReference, Record<string, unknown>]>) => {
  for (let start = 0; start < entries.length; start += BATCH_LIMIT) {
    const batch = adminDb.batch();
    entries.slice(start, start + BATCH_LIMIT).forEach(([reference, data]) => batch.set(reference, clean(data), { merge: true }));
    await batch.commit();
  }
};

export const getChannelEntries = async (): Promise<ChannelEntry[]> =>
  ((await IMPORT.doc('config').get()).get('channels') || []) as ChannelEntry[];

// Moderation tab switch: parser listings are published at once instead of waiting in moderation.
export const getAutoApprove = async () => (await IMPORT.doc('config').get()).get('autoApprove') === true;

export const saveChannelEntries = (channels: ChannelEntry[]) => IMPORT.doc('config').set(clean({ channels }), { merge: true });

export const getChannelStates = async (): Promise<Record<string, ChannelState>> =>
  ((await IMPORT.doc('state').get()).get('channels') || {}) as Record<string, ChannelState>;

export const saveChannelState = (channel: string, state: ChannelState) =>
  IMPORT.doc('state').set({ channels: { [channel]: state } }, { merge: true });

export const savePosts = (posts: TelegramPost[]) =>
  writeInBatches(posts.map(post => [POSTS.doc(post.key), { post }]));

// Keys of the posts already collected from one source (site sources read each page once).
export const loadPostKeys = async (channel: string) =>
  new Set((await POSTS.where('post.channel', '==', channel).select('post.key').get()).docs.map(doc => doc.id));

export const loadPosts = async (): Promise<StoredPost[]> =>
  (await POSTS.get()).docs.map(doc => doc.data() as StoredPost).filter(item => item.post?.key);

export const savePass = (field: 'pass1' | 'pass2', values: Record<string, Pass1 | Pass2>) =>
  writeInBatches(Object.entries(values).map(([key, value]) => [POSTS.doc(key), { [field]: value }]));

export const clearPass = (keys: string[]) =>
  writeInBatches(keys.map(key => [POSTS.doc(key), { pass1: null, pass2: null }]));

export const saveUploaded = (entries: Record<string, UploadedEntry>) =>
  writeInBatches(Object.entries(entries).map(([key, uploaded]) => [POSTS.doc(key), { uploaded }]));

export const getRun = async (): Promise<ImportRun | null> => ((await IMPORT.doc('run').get()).data() as ImportRun) || null;

export const saveRun = (run: Partial<ImportRun>) => IMPORT.doc('run').set(clean(run), { merge: true });

// A running import writes heartbeatAt with its log; a silent run has died (closed terminal, sleeping computer).
const isAlive = (run: ImportRun | undefined) => isRunAlive(run);

// Update pressed on the site after the last run started: the watcher on the computer runs it.
export const isRequested = (run?: ImportRun | null) => Boolean(run?.requestedAt && (!run.startedAt || run.requestedAt > run.startedAt));

export const claimRun = async (mode: 'manual' | 'scheduled' = 'scheduled'): Promise<boolean> => adminDb.runTransaction(async transaction => {
  const reference = IMPORT.doc('run');
  const current = (await transaction.get(reference)).data() as ImportRun | undefined;
  if (isAlive(current)) return false;
  const now = new Date().toISOString();
  transaction.set(reference, { running: true, step: 'queued', mode, startedAt: now, heartbeatAt: now, cancelRequested: false, log: [] });
  return true;
});

// Stop button: a live run is asked to stop (it checks between batches); a dead one is closed right away.
export const requestStop = async () => adminDb.runTransaction(async transaction => {
  const reference = IMPORT.doc('run');
  const current = (await transaction.get(reference)).data() as ImportRun | undefined;
  if (!current?.running) return;
  if (isAlive(current)) {
    transaction.set(reference, { cancelRequested: true }, { merge: true });
  } else {
    transaction.set(reference, {
      running: false,
      step: '',
      ok: false,
      error: STOPPED_BY_ADMIN,
      finishedAt: new Date().toISOString()
    }, { merge: true });
  }
});

export const isStopRequested = async () => Boolean((await IMPORT.doc('run').get()).get('cancelRequested'));

// Removing a channel forgets it completely: scan position and collected posts (with their Gemini answers).
export const forgetChannel = async (channel: string) => {
  await IMPORT.doc('state').set({ channels: { [channel]: FieldValue.delete() } }, { merge: true });
  const posts = await POSTS.where('post.channel', '==', channel).get();
  for (let start = 0; start < posts.docs.length; start += BATCH_LIMIT) {
    const batch = adminDb.batch();
    posts.docs.slice(start, start + BATCH_LIMIT).forEach(doc => batch.delete(doc.ref));
    await batch.commit();
  }
  return posts.size;
};
