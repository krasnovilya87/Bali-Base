import { firebaseAdminApp } from '../firebaseAdmin';
import firebaseConfig from '../../config/firebaseConfig';
import { DEFAULT_FIRST_DAYS, isTelegramConfigured } from './collector';
import { runImport } from './pipeline';
import { DEFAULT_EVERY_DAYS, isDue, nextRunAt, SCHEDULE_DAYS } from './schedule';
import { parseSiteUrl, siteSourceName } from './siteCollector';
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
const CHANNEL_RE = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;
const MIN_SCAN_DAYS = 1;
const MAX_SCAN_DAYS = 365;
const SCHEDULER_TICK_MS = 60 * 60 * 1000;

export class SourceInputError extends Error {}

// "@name", "name", "t.me/name", "https://t.me/s/name/123", "telegram.me/name", "tg://resolve?domain=name".
export const normalizeChannel = (value: string) => {
  const raw = value.trim();
  const resolve = raw.match(/^tg:\/\/resolve\?domain=([^&\s]+)/i);
  if (resolve) return resolve[1];
  const path = raw
    .replace(/^https?:\/\//i, '')
    .replace(/^(www\.)?(t\.me|telegram\.me|telegram\.dog)\//i, '')
    .replace(/^s\//i, '')
    .replace(/^@/, '');
  return path.split(/[/?#\s]/)[0];
};

const isTelegramInput = (value: string) => /^(@|tg:\/\/)|^(https?:\/\/)?(www\.)?(t\.me|telegram\.me|telegram\.dog)\//i.test(value.trim())
  || CHANNEL_RE.test(value.trim());

const findEntry = (entries: ChannelEntry[], raw: string) => {
  const key = raw.trim().toLowerCase();
  const channel = normalizeChannel(raw).toLowerCase();
  return entries.find(item => item.name.toLowerCase() === key || item.name.toLowerCase() === channel);
};

export const getAvailability = () => (isTelegramConfigured()
  ? { available: true, telegramAvailable: true }
  : {
      available: true,
      telegramAvailable: false,
      reason: 'TELEGRAM_SESSION, TELEGRAM_API_ID and TELEGRAM_API_HASH are not set on the server: Telegram channels are skipped, sites still work.'
    });

const parseDays = (rawDays: unknown) => {
  const days = Math.round(Number(rawDays ?? DEFAULT_FIRST_DAYS));
  if (!Number.isFinite(days) || days < MIN_SCAN_DAYS || days > MAX_SCAN_DAYS) {
    throw new SourceInputError(`The scan period must be from ${MIN_SCAN_DAYS} to ${MAX_SCAN_DAYS} days.`);
  }
  return days;
};

const parseEveryDays = (raw: unknown) => {
  const value = Math.round(Number(raw ?? DEFAULT_EVERY_DAYS));
  if (!(SCHEDULE_DAYS as readonly number[]).includes(value)) {
    throw new SourceInputError(`The update frequency must be one of ${SCHEDULE_DAYS.join(', ')} days.`);
  }
  return value;
};

/** Adds a Telegram channel or a web page. Answers with the source names, as before. */
export const addChannel = async (raw: string, rawDays: unknown, rawEveryDays?: unknown, rawType?: unknown) => {
  const input = raw.trim();
  if (!input) throw new SourceInputError('Enter a Telegram channel or a site address.');
  const days = parseDays(rawDays);
  const everyDays = parseEveryDays(rawEveryDays);
  const type = rawType === 'site' || rawType === 'telegram' ? rawType : (isTelegramInput(input) ? 'telegram' : 'site');
  let entry: ChannelEntry;

  if (type === 'telegram') {
    if (/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\/(\+|joinchat\/)/i.test(input)) {
      throw new SourceInputError('Private invite links cannot be read: use the public @username of the channel or chat.');
    }
    const channel = normalizeChannel(input);
    if (!CHANNEL_RE.test(channel)) {
      throw new SourceInputError('Enter a public channel username (5-32 letters, digits or _) or a t.me link.');
    }
    entry = { name: channel, type: 'telegram', days, everyDays };
  } else {
    const url = parseSiteUrl(input);
    if (!url) throw new SourceInputError('Enter a full site address, e.g. https://example.com/listings.');
    entry = { name: siteSourceName(url), type: 'site', url: url.href, days, everyDays };
  }

  const entries = await getChannelEntries();
  if (findEntry(entries, entry.name)) throw new SourceInputError('This source is already in the list.');
  entries.push(entry);
  await saveChannelEntries(entries);
  return entries.map(item => item.name);
};

// Removing a source also forgets its scan position and collected posts, so adding it again starts a clean
// first scan for the period chosen then. Listings already on the site stay.
export const removeChannel = async (raw: string) => {
  const all = await getChannelEntries();
  const target = findEntry(all, raw);
  const entries = all.filter(item => item !== target);
  await saveChannelEntries(entries);
  if (target) await forgetChannel(target.name);
  return entries.map(entry => entry.name);
};

// Checkbox and frequency in the admin tab: only checked sources are updated.
export const updateChannel = async (raw: string, patch: { enabled?: unknown; everyDays?: unknown }) => {
  const entries = await getChannelEntries();
  const entry = findEntry(entries, raw);
  if (!entry) throw new SourceInputError('Source not found.');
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

/**
 * Local automatic runs: while the API process is up, once an hour the due sources are updated.
 * On Cloud Run the job is started by Cloud Scheduler instead (npm run telegram:import), so this stays off there.
 * PARSER_SCHEDULE=off disables it.
 */
export const startParserScheduler = () => {
  if (JOB_NAME || process.env.PARSER_SCHEDULE === 'off') return;
  const tick = async () => {
    try {
      const [entries, states, run] = await Promise.all([getChannelEntries(), getChannelStates(), getRun()]);
      if (run?.running || !entries.some(entry => isDue(entry, states[entry.name]))) return;
      if (await startImport('scheduled')) console.log('[Parser] scheduled run started');
    } catch (error: any) {
      console.error('[Parser] scheduler:', error.message);
    }
  };
  setTimeout(() => void tick(), 60_000);
  setInterval(() => void tick(), SCHEDULER_TICK_MS);
};
