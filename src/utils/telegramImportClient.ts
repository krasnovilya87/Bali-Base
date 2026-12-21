// Admin tab of the parser. Sources and the run status live in Firestore (telegram_import/*), so the tab works
// on the live site too. The import itself runs on the owner's computer: the Update button starts it through the
// local API when the site runs there, otherwise it leaves a request that the next check on the computer runs.
import { collection, deleteField, doc, getDoc, getDocs, query, runTransaction, setDoc, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { getFirebaseRequestHeaders } from './firebaseRequestHeaders';
import {
  buildSourceEntry,
  DEFAULT_EVERY_DAYS,
  DEFAULT_FIRST_DAYS,
  findSource,
  isRunAlive,
  nextRunAt,
  ParserSourceError,
  parseEveryDays,
  SCHEDULE_DAYS,
  type ParserSourceEntry,
  type ParserSourceState,
  type ParserSourceType
} from './parserSources';

export type { ParserSourceType };
export type TelegramImportSection = 'ads' | 'services' | 'afisha' | 'life' | 'housing' | 'transport' | 'investments';
export type TelegramImportSummary = {
  created: Record<TelegramImportSection, number>;
  reposts: number;
  removed?: number;
  skipped: number;
  photoErrors: number;
  failed: number;
};
export type TelegramImportSourceProgress = {
  collected: number;
  total: number;
  waiting: number;
  rejected: number;
  listings: number;
};
// Written by the parser while it works (stage, done of total, listings created, numbers of every source).
export type TelegramImportProgress = {
  phase: 'collect' | 'pass1' | 'pass2' | 'upload';
  done: number;
  total: number;
  created: Record<TelegramImportSection, number>;
  sources: Record<string, TelegramImportSourceProgress>;
};
export type TelegramImportRun = {
  startedAt: string;
  finishedAt?: string;
  ok?: boolean;
  error?: string;
  summary?: TelegramImportSummary;
  progress?: TelegramImportProgress;
};
export type TelegramImportStatus = {
  available: boolean;
  telegramAvailable?: boolean;
  reason?: string;
  scheduleDays?: number[];
  channels: Array<{
    name: string;
    type?: ParserSourceType;
    url?: string;
    enabled: boolean;
    firstScanDays: number;
    everyDays?: number;
    nextRunAt?: string | null;
    lastMessageId: number;
    posts: number;
    scannedAt: string | null;
  }>;
  running: boolean;
  stopping?: boolean;
  // Update was pressed on the live site and waits for the computer.
  requestedAt?: string | null;
  // The parser watcher on the owner's computer is running (it marks itself every minute).
  agentOnline?: boolean;
  step: string;
  log: string[];
  lastRun: TelegramImportRun | null;
};

export type TelegramImportChannel = TelegramImportStatus['channels'][number];

export const TELEGRAM_IMPORT_API_UNAVAILABLE = 'TELEGRAM_IMPORT_API_UNAVAILABLE';
// Error text for a source mistake: "PARSER_SOURCE:<code>", shown by the tab as admin.telegram.error.<code>.
export const PARSER_SOURCE_ERROR_PREFIX = 'PARSER_SOURCE:';
const STOPPED_BY_ADMIN = 'Stopped by admin';
const BATCH_LIMIT = 400;

const IMPORT = 'telegram_import';
const configRef = () => doc(db, IMPORT, 'config');
const stateRef = () => doc(db, IMPORT, 'state');
const runRef = () => doc(db, IMPORT, 'run');
const agentRef = () => doc(db, IMPORT, 'agent');
const AGENT_ONLINE_MS = 3 * 60 * 1000;

const isAgentOnline = async () => {
  const onlineAt = (await getDoc(agentRef())).get('onlineAt');
  return Boolean(onlineAt && Date.now() - Date.parse(onlineAt) < AGENT_ONLINE_MS);
};

const sourceError = (error: unknown) => (error instanceof ParserSourceError
  ? new Error(`${PARSER_SOURCE_ERROR_PREFIX}${error.code}`)
  : error);

const getEndpoint = (suffix = '') => {
  const apiBaseUrl = (import.meta as any).env?.VITE_API_BASE_URL ||
    (import.meta as any).env?.BALI_BASE_API_URL ||
    '';
  return `${String(apiBaseUrl).replace(/\/$/, '')}/api/admin/telegram-import${suffix}`;
};

// Local API of the computer that runs the import (only reachable when the site is started there).
const requestLocalApi = async (suffix: string, init: RequestInit = {}) => {
  const headers = await getFirebaseRequestHeaders({
    authError: 'Administrator authentication is required.',
    contentType: init.body ? 'application/json' : undefined
  });
  let response: Response;
  try {
    response = await fetch(getEndpoint(suffix), { ...init, headers });
  } catch {
    throw new Error(TELEGRAM_IMPORT_API_UNAVAILABLE);
  }
  const payload = await response.json().catch(() => null);
  // The live API has no parser (404/405 or an HTML page); the Vite proxy answers 5xx without JSON when the
  // local API server is not started.
  if (!payload && [404, 405, 500, 501, 502, 503, 504].includes(response.status)) throw new Error(TELEGRAM_IMPORT_API_UNAVAILABLE);
  if (!response.ok || !payload?.ok) throw new Error(payload?.error || 'Parser request failed.');
  return payload;
};

const readEntries = async () => ((await getDoc(configRef())).get('channels') || []) as ParserSourceEntry[];

export const loadTelegramImportStatus = async (): Promise<TelegramImportStatus> => {
  const [config, state, runSnapshot, agentOnline] = await Promise.all([
    getDoc(configRef()), getDoc(stateRef()), getDoc(runRef()), isAgentOnline().catch(() => false)
  ]);
  const entries = (config.get('channels') || []) as ParserSourceEntry[];
  const states = (state.get('channels') || {}) as Record<string, ParserSourceState>;
  const run = runSnapshot.exists() ? runSnapshot.data() as Record<string, any> : null;
  // A run of a computer that went to sleep or was switched off is shown as finished.
  const running = isRunAlive(run);
  const requestedAt = run?.requestedAt && (!run.startedAt || run.requestedAt > run.startedAt) ? run.requestedAt : null;
  return {
    available: true,
    scheduleDays: [...SCHEDULE_DAYS],
    channels: entries.map(entry => ({
      name: entry.name,
      type: entry.type || 'telegram',
      url: entry.type === 'site' ? entry.url || '' : `https://t.me/${entry.name}`,
      enabled: entry.enabled !== false,
      firstScanDays: entry.days || DEFAULT_FIRST_DAYS,
      everyDays: entry.everyDays || DEFAULT_EVERY_DAYS,
      lastMessageId: states[entry.name]?.lastId || 0,
      posts: states[entry.name]?.posts || 0,
      scannedAt: states[entry.name]?.scannedAt || null,
      nextRunAt: entry.enabled === false ? null : nextRunAt(entry, states[entry.name])
    })),
    running,
    stopping: Boolean(running && run?.cancelRequested),
    requestedAt,
    agentOnline,
    step: running ? run?.step || '' : '',
    log: run?.log || [],
    lastRun: run?.startedAt
      ? {
          startedAt: run.startedAt,
          finishedAt: run.finishedAt,
          ok: run.running && !running ? false : run.ok,
          error: run.running && !running ? STOPPED_BY_ADMIN : run.error,
          summary: run.summary,
          progress: run.progress
        }
      : null
  };
};

const updateEntries = async (change: (entries: ParserSourceEntry[]) => ParserSourceEntry[]) => {
  try {
    return await runTransaction(db, async transaction => {
      const snapshot = await transaction.get(configRef());
      const entries = change(((snapshot.get('channels') || []) as ParserSourceEntry[]).map(entry => ({ ...entry })));
      transaction.set(configRef(), { channels: JSON.parse(JSON.stringify(entries)) }, { merge: true });
      return entries.map(entry => entry.name);
    });
  } catch (error) {
    throw sourceError(error);
  }
};

export const addTelegramImportChannel = async (
  channel: string,
  days: number,
  everyDays?: number,
  type?: ParserSourceType
): Promise<string[]> => {
  let entry: ParserSourceEntry;
  try {
    entry = buildSourceEntry(channel, days, everyDays, type);
  } catch (error) {
    throw sourceError(error);
  }
  return updateEntries(entries => {
    if (findSource(entries, entry.name)) throw new ParserSourceError('duplicate', 'This source is already in the list.');
    return [...entries, entry];
  });
};

const changeEntry = (source: string, change: (entry: ParserSourceEntry) => void) => updateEntries(entries => {
  const entry = findSource(entries, source);
  if (!entry) throw new ParserSourceError('notFound', 'Source not found.');
  change(entry);
  return entries;
});

export const setTelegramImportChannelEnabled = async (channel: string, enabled: boolean) => {
  await changeEntry(channel, entry => { entry.enabled = enabled; });
};

export const setParserSourceSchedule = async (source: string, everyDays: number) => {
  const value = parseEveryDays(everyDays);
  await changeEntry(source, entry => { entry.everyDays = value; });
};

// Removing a source also forgets its scan position and collected posts; listings already on the site stay.
export const removeTelegramImportChannel = async (channel: string): Promise<string[]> => {
  const target = findSource(await readEntries(), channel);
  const names = await updateEntries(entries => entries.filter(entry => entry.name !== target?.name));
  if (target) {
    await setDoc(stateRef(), { channels: { [target.name]: deleteField() } }, { merge: true });
    const posts = await getDocs(query(collection(db, 'telegram_posts'), where('post.channel', '==', target.name)));
    for (let start = 0; start < posts.docs.length; start += BATCH_LIMIT) {
      const batch = writeBatch(db);
      posts.docs.slice(start, start + BATCH_LIMIT).forEach(item => batch.delete(item.ref));
      await batch.commit();
    }
  }
  return names;
};

// Moderation tab switch: parser listings are published at once (the import reads it before uploading).
export const loadParserAutoApprove = async () => (await getDoc(configRef())).get('autoApprove') === true;

export const setParserAutoApprove = async (autoApprove: boolean) => {
  await setDoc(configRef(), { autoApprove }, { merge: true });
};

/** "started": the computer runs it now (local API or the watcher); "queued": it starts when the computer is on. */
export const startTelegramImport = async (): Promise<'started' | 'queued'> => {
  try {
    await requestLocalApi('/run', { method: 'POST' });
    return 'started';
  } catch (error) {
    if (!(error instanceof Error) || error.message !== TELEGRAM_IMPORT_API_UNAVAILABLE) throw error;
  }
  await setDoc(runRef(), { requestedAt: new Date().toISOString() }, { merge: true });
  return (await isAgentOnline().catch(() => false)) ? 'started' : 'queued';
};

// A live run is asked to stop (it checks between batches); a dead one, or a waiting request, is closed right away.
export const stopTelegramImport = async () => {
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(runRef());
    const run = snapshot.data() as Record<string, any> | undefined;
    if (isRunAlive(run)) {
      transaction.set(runRef(), { cancelRequested: true }, { merge: true });
    } else {
      transaction.set(runRef(), {
        requestedAt: deleteField(),
        ...(run?.running ? { running: false, step: '', ok: false, error: STOPPED_BY_ADMIN, finishedAt: new Date().toISOString() } : {})
      }, { merge: true });
    }
  });
};
