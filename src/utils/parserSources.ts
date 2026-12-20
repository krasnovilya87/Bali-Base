// Parser sources (Telegram channels and web pages), shared by the admin tab and the server.
// The admin tab edits them straight in Firestore (telegram_import/config), so sources can be added from the live
// site too; the import itself runs on the owner's computer.

export type ParserSourceType = 'telegram' | 'site';
export type ParserSourceEntry = {
  name: string;
  type?: ParserSourceType;
  url?: string;
  days?: number;
  everyDays?: number;
  enabled?: boolean;
};
export type ParserSourceState = { lastId: number; posts: number; scannedAt?: string };

export const DEFAULT_FIRST_DAYS = 30;
export const MIN_SCAN_DAYS = 1;
export const MAX_SCAN_DAYS = 365;
export const SCHEDULE_DAYS = [1, 2, 3, 7] as const;
export const DEFAULT_EVERY_DAYS = 1;
// A source scanned a little less than N days ago is still due, so a check at a slightly earlier hour updates it.
const DUE_SLACK_MS = 3 * 60 * 60 * 1000;
const CHANNEL_RE = /^[A-Za-z][A-Za-z0-9_]{3,31}$/;

// Error codes; the admin tab shows them as admin.telegram.error.<code>.
export type ParserSourceErrorCode = 'empty' | 'private' | 'badChannel' | 'badSite' | 'badDays' | 'badFrequency' | 'duplicate' | 'notFound';
export class ParserSourceError extends Error {
  constructor(public code: ParserSourceErrorCode, message: string) {
    super(message);
  }
}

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

const isTelegramInput = (value: string) =>
  /^(@|tg:\/\/)|^(https?:\/\/)?(www\.)?(t\.me|telegram\.me|telegram\.dog)\//i.test(value.trim()) || CHANNEL_RE.test(value.trim());

export const parseSiteUrl = (raw: string): URL | null => {
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null;
    // Local and private addresses are refused: the parser must not read its own network.
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i.test(url.hostname)) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
};

// Source id kept in Firestore: "site_" + host and path, safe for document ids.
export const siteSourceName = (url: URL) => `site_${(url.host + url.pathname).toLowerCase()
  .replace(/^www\./, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`.slice(0, 80);

export const parseScanDays = (raw: unknown) => {
  const days = Math.round(Number(raw ?? DEFAULT_FIRST_DAYS));
  if (!Number.isFinite(days) || days < MIN_SCAN_DAYS || days > MAX_SCAN_DAYS) {
    throw new ParserSourceError('badDays', `The scan period must be from ${MIN_SCAN_DAYS} to ${MAX_SCAN_DAYS} days.`);
  }
  return days;
};

export const parseEveryDays = (raw: unknown) => {
  const value = Math.round(Number(raw ?? DEFAULT_EVERY_DAYS));
  if (!(SCHEDULE_DAYS as readonly number[]).includes(value)) {
    throw new ParserSourceError('badFrequency', `The update frequency must be one of ${SCHEDULE_DAYS.join(', ')} days.`);
  }
  return value;
};

export const findSource = (entries: ParserSourceEntry[], raw: string) => {
  const key = raw.trim().toLowerCase();
  const channel = normalizeChannel(raw).toLowerCase();
  return entries.find(item => item.name.toLowerCase() === key || item.name.toLowerCase() === channel);
};

/** A new source from what the admin typed: a Telegram channel or a web page. */
export const buildSourceEntry = (raw: string, rawDays: unknown, rawEveryDays?: unknown, rawType?: unknown): ParserSourceEntry => {
  const input = raw.trim();
  if (!input) throw new ParserSourceError('empty', 'Enter a Telegram channel or a site address.');
  const days = parseScanDays(rawDays);
  const everyDays = parseEveryDays(rawEveryDays);
  const type = rawType === 'site' || rawType === 'telegram' ? rawType : (isTelegramInput(input) ? 'telegram' : 'site');
  if (type === 'telegram') {
    if (/^(https?:\/\/)?(www\.)?(t\.me|telegram\.me)\/(\+|joinchat\/)/i.test(input)) {
      throw new ParserSourceError('private', 'Private invite links cannot be read: use the public @username of the channel or chat.');
    }
    const channel = normalizeChannel(input);
    if (!CHANNEL_RE.test(channel)) {
      throw new ParserSourceError('badChannel', 'Enter a public channel username (5-32 letters, digits or _) or a t.me link.');
    }
    return { name: channel, type: 'telegram', days, everyDays, enabled: true };
  }
  const url = parseSiteUrl(input);
  if (!url) throw new ParserSourceError('badSite', 'Enter a full site address, e.g. https://example.com/listings.');
  return { name: siteSourceName(url), type: 'site', url: url.href, days, everyDays, enabled: true };
};

export const nextRunAt = (entry: ParserSourceEntry, state?: ParserSourceState) => {
  if (!state?.scannedAt) return null;
  return new Date(Date.parse(state.scannedAt) + (entry.everyDays || DEFAULT_EVERY_DAYS) * 86_400_000).toISOString();
};

// Sources the scheduled check updates now: checked, and not scanned within their frequency.
export const isDue = (entry: ParserSourceEntry, state?: ParserSourceState, now = Date.now()) => {
  if (entry.enabled === false) return false;
  const next = nextRunAt(entry, state);
  return !next || Date.parse(next) - DUE_SLACK_MS <= now;
};

// A run that wrote no heartbeat for this long has died and no longer blocks a new one.
export const DEAD_RUN_MS = 5 * 60 * 1000;
export const isRunAlive = (run?: { running?: boolean; heartbeatAt?: string; startedAt?: string } | null) => Boolean(run?.running
  && Date.now() - Date.parse(run.heartbeatAt || run.startedAt || '') < DEAD_RUN_MS);
