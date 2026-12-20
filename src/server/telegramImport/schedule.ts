// How often each parser source is updated by the scheduled run (the admin button updates all checked ones).
import type { ChannelEntry, ChannelState } from './store';

export const SCHEDULE_DAYS = [1, 2, 3, 7] as const;
export const DEFAULT_EVERY_DAYS = 1;
// A source scanned a little less than N days ago is still due, so a daily run at a slightly earlier hour updates it.
const DUE_SLACK_MS = 3 * 60 * 60 * 1000;

export const nextRunAt = (entry: ChannelEntry, state?: ChannelState) => {
  if (!state?.scannedAt) return null;
  return new Date(Date.parse(state.scannedAt) + (entry.everyDays || DEFAULT_EVERY_DAYS) * 86_400_000).toISOString();
};

export const isDue = (entry: ChannelEntry, state?: ChannelState, now = Date.now()) => {
  if (entry.enabled === false) return false;
  const next = nextRunAt(entry, state);
  return !next || Date.parse(next) - DUE_SLACK_MS <= now;
};
