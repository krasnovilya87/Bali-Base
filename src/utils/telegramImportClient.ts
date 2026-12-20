import { getFirebaseRequestHeaders } from './firebaseRequestHeaders';

export type TelegramImportSection = 'ads' | 'services' | 'afisha' | 'life';
export type TelegramImportSummary = {
  created: Record<TelegramImportSection, number>;
  reposts: number;
  removed?: number;
  skipped: number;
  photoErrors: number;
  failed: number;
};
export type TelegramImportRun = {
  startedAt: string;
  finishedAt?: string;
  ok?: boolean;
  error?: string;
  summary?: TelegramImportSummary;
};
export type ParserSourceType = 'telegram' | 'site';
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
  step: string;
  log: string[];
  lastRun: TelegramImportRun | null;
};

export type TelegramImportChannel = TelegramImportStatus['channels'][number];

const getEndpoint = (suffix = '') => {
  const apiBaseUrl = (import.meta as any).env?.VITE_API_BASE_URL ||
    (import.meta as any).env?.BALI_BASE_API_URL ||
    '';
  return `${String(apiBaseUrl).replace(/\/$/, '')}/api/admin/telegram-import${suffix}`;
};

const request = async (suffix: string, init: RequestInit = {}) => {
  const headers = await getFirebaseRequestHeaders({
    authError: 'Administrator authentication is required.',
    contentType: init.body ? 'application/json' : undefined
  });
  let response: Response;
  try {
    response = await fetch(getEndpoint(suffix), { ...init, headers });
  } catch {
    // No answer at all: the local API server (port 3001) is not running.
    throw new Error(TELEGRAM_IMPORT_API_UNAVAILABLE);
  }
  const payload = await response.json().catch(() => null);
  // The production API (Cloud Run) has no parser and answers 404/405 or an HTML page; the Vite dev proxy
  // answers 500/502/504 without JSON when the API server is not started.
  if (!payload && [404, 405, 500, 501, 502, 503, 504].includes(response.status)) throw new Error(TELEGRAM_IMPORT_API_UNAVAILABLE);
  if (!response.ok || !payload?.ok) throw new Error(payload?.error || 'Telegram import request failed.');
  return payload;
};

export const TELEGRAM_IMPORT_API_UNAVAILABLE = 'TELEGRAM_IMPORT_API_UNAVAILABLE';

export const loadTelegramImportStatus = async (): Promise<TelegramImportStatus> => request('');

export const addTelegramImportChannel = async (
  channel: string,
  days: number,
  everyDays?: number,
  type?: ParserSourceType
): Promise<string[]> =>
  (await request('/channels', { method: 'POST', body: JSON.stringify({ channel, days, everyDays, type }) })).channels;

export const setParserSourceSchedule = async (source: string, everyDays: number) => {
  await request(`/channels/${encodeURIComponent(source)}`, { method: 'PATCH', body: JSON.stringify({ everyDays }) });
};

export const removeTelegramImportChannel = async (channel: string): Promise<string[]> =>
  (await request(`/channels/${encodeURIComponent(channel)}`, { method: 'DELETE' })).channels;

export const startTelegramImport = async () => {
  await request('/run', { method: 'POST' });
};

export const setTelegramImportChannelEnabled = async (channel: string, enabled: boolean) => {
  await request(`/channels/${encodeURIComponent(channel)}`, { method: 'PATCH', body: JSON.stringify({ enabled }) });
};

export const stopTelegramImport = async () => {
  await request('/stop', { method: 'POST' });
};
