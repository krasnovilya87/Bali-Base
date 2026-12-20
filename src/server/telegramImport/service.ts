import { firebaseAdminApp } from '../firebaseAdmin';
import firebaseConfig from '../../config/firebaseConfig';
import { DEFAULT_FIRST_DAYS, isTelegramConfigured } from './collector';
import { runImport } from './pipeline';
import { DEFAULT_EVERY_DAYS, nextRunAt, SCHEDULE_DAYS } from './schedule';
import { buildSourceEntry, findSource, parseEveryDays, ParserSourceError } from '../../utils/parserSources';
import {
  claimRun,
  forgetChannel,
  getChannelEntries,
  getChannelStates,
  getRun,
  requestStop,
  saveChannelEntries,
  saveRun,
  type ChannelEntry
} from './store';

// The import runs on Cloud Run as a separate job (it takes minutes) when TELEGRAM_IMPORT_JOB is set;
// otherwise (local development) it runs in this API process.
const JOB_NAME = process.env.TELEGRAM_IMPORT_JOB || '';
const JOB_REGION = process.env.TELEGRAM_IMPORT_REGION || 'asia-southeast1';
// Input mistakes answer 400 in routes.ts.
export { ParserSourceError as SourceInputError } from '../../utils/parserSources';

export const getAvailability = () => (isTelegramConfigured()
  ? { available: true, telegramAvailable: true }
  : {
      available: true,
      telegramAvailable: false,
      reason: 'TELEGRAM_SESSION, TELEGRAM_API_ID and TELEGRAM_API_HASH are not set on the server: Telegram channels are skipped, sites still work.'
    });

/** Adds a Telegram channel or a web page. Answers with the source names, as before. */
export const addChannel = async (raw: string, rawDays: unknown, rawEveryDays?: unknown, rawType?: unknown) => {
  const entry = buildSourceEntry(raw, rawDays, rawEveryDays, rawType);
  const entries = await getChannelEntries();
  if (findSource(entries, entry.name)) throw new ParserSourceError('duplicate', 'This source is already in the list.');
  entries.push(entry);
  await saveChannelEntries(entries);
  return entries.map(item => item.name);
};

// Removing a source also forgets its scan position and collected posts, so adding it again starts a clean
// first scan for the period chosen then. Listings already on the site stay.
export const removeChannel = async (raw: string) => {
  const all = await getChannelEntries();
  const target = findSource(all, raw);
  const entries = all.filter(item => item !== target);
  await saveChannelEntries(entries);
  if (target) await forgetChannel(target.name);
  return entries.map(entry => entry.name);
};

// Checkbox and frequency in the admin tab: only checked sources are updated.
export const updateChannel = async (raw: string, patch: { enabled?: unknown; everyDays?: unknown }) => {
  const entries = await getChannelEntries();
  const entry = findSource(entries, raw);
  if (!entry) throw new ParserSourceError('notFound', 'Source not found.');
  if (patch.enabled !== undefined) entry.enabled = patch.enabled !== false;
  if (patch.everyDays !== undefined) entry.everyDays = parseEveryDays(patch.everyDays);
  await saveChannelEntries(entries);
  return entries.map(item => item.name);
};

export const setChannelEnabled = (raw: string, enabled: unknown) => updateChannel(raw, { enabled });

export const stopImport = () => requestStop();

const sourceType = (entry: ChannelEntry) => entry.type || 'telegram';

export const getStatus = async () => {
  const [entries, states, run] = await Promise.all([getChannelEntries(), getChannelStates(), getRun()]);
  return {
    ...getAvailability(),
    scheduleDays: SCHEDULE_DAYS,
    channels: entries.map(entry => ({
      name: entry.name,
      type: sourceType(entry),
      url: entry.type === 'site' ? entry.url || '' : `https://t.me/${entry.name}`,
      enabled: entry.enabled !== false,
      firstScanDays: entry.days || DEFAULT_FIRST_DAYS,
      everyDays: entry.everyDays || DEFAULT_EVERY_DAYS,
      lastMessageId: states[entry.name]?.lastId || 0,
      posts: states[entry.name]?.posts || 0,
      scannedAt: states[entry.name]?.scannedAt || null,
      nextRunAt: entry.enabled === false ? null : nextRunAt(entry, states[entry.name])
    })),
    running: Boolean(run?.running),
    stopping: Boolean(run?.running && run.cancelRequested),
    step: run?.step || '',
    log: run?.log || [],
    lastRun: run ? { startedAt: run.startedAt, finishedAt: run.finishedAt, ok: run.ok, error: run.error, summary: run.summary } : null
  };
};

const startCloudRunJob = async () => {
  const { access_token: accessToken } = await firebaseAdminApp.options.credential!.getAccessToken();
  const url = `https://run.googleapis.com/v2/projects/${firebaseConfig.projectId}/locations/${JOB_REGION}/jobs/${JOB_NAME}:run`;
  const response = await fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) {
    const payload: any = await response.json().catch(() => null);
    throw new Error(payload?.error?.message || `Cloud Run job start failed (${response.status}).`);
  }
};

/**
 * The admin button updates every checked source now ("manual"); the scheduler updates only the due ones.
 */
export const startImport = async (mode: 'manual' | 'scheduled' = 'manual') => {
  const entries = await getChannelEntries();
  if (!entries.length) throw new Error('Add at least one source first.');
  if (!entries.some(entry => entry.enabled !== false)) throw new Error('Check at least one source to update.');
  if (!(await claimRun(mode))) return false;
  if (JOB_NAME) {
    try {
      await startCloudRunJob();
    } catch (error: any) {
      await saveRun({ running: false, step: '', ok: false, error: error.message, finishedAt: new Date().toISOString() });
      throw error;
    }
  } else {
    void runImport({ onlyDue: mode === 'scheduled' }).catch(error => console.error('[Parser] run failed:', error));
  }
  return true;
};
