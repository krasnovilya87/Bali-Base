import React, { useCallback, useEffect, useState } from 'react';
import { Globe, Plus, RefreshCw, Send, Square, Trash2 } from 'lucide-react';
import { useI18n } from '../../../i18nContext';
import Del from '../../Del';
import {
  addTelegramImportChannel,
  loadTelegramImportStatus,
  removeTelegramImportChannel,
  setParserSourceSchedule,
  setTelegramImportChannelEnabled,
  startTelegramImport,
  stopTelegramImport,
  PARSER_SOURCE_ERROR_PREFIX,
  TELEGRAM_IMPORT_API_UNAVAILABLE,
  type TelegramImportSection,
  type TelegramImportSourceProgress,
  type TelegramImportStatus
} from '../../../utils/telegramImportClient';

type TelegramImportTabProps = {
  showToast?: (message: string) => void;
};

const SECTIONS: TelegramImportSection[] = ['housing', 'transport', 'investments', 'services', 'ads', 'afisha', 'life'];
const STOPPED_BY_ADMIN = 'Stopped by admin'; // same text as the server's run error
const POLL_MS = 3000;
const DEFAULT_SCAN_DAYS = 30;
const MAX_SCAN_DAYS = 365;
const SCHEDULE_DAYS = [1, 2, 3, 7];
const DEFAULT_EVERY_DAYS = 1;

// "example.com/listings" for a site source.
const siteLabel = (url = '') => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

// "29.10 14:35" in the admin's local time.
const formatScanDate = (iso: string) => {
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};

export function TelegramImportTab({ showToast }: TelegramImportTabProps) {
  const { tr } = useI18n();
  const [status, setStatus] = useState<TelegramImportStatus | null>(null);
  const [error, setError] = useState('');
  const [channelInput, setChannelInput] = useState('');
  const [scanDays, setScanDays] = useState(String(DEFAULT_SCAN_DAYS));
  const [everyDays, setEveryDays] = useState(DEFAULT_EVERY_DAYS);
  const [busy, setBusy] = useState(false);

  const errorText = useCallback((requestError: unknown) => {
    const message = requestError instanceof Error ? requestError.message : String(requestError);
    if (message.startsWith(PARSER_SOURCE_ERROR_PREFIX)) return tr(`admin.telegram.error.${message.slice(PARSER_SOURCE_ERROR_PREFIX.length)}`);
    return message === TELEGRAM_IMPORT_API_UNAVAILABLE ? tr('admin.telegram.localOnly') : message;
  }, [tr]);

  const refresh = useCallback(async () => {
    try {
      setStatus(await loadTelegramImportStatus());
      setError('');
    } catch (requestError) {
      setError(errorText(requestError));
    }
  }, [errorText]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!status?.running && !status?.requestedAt) return undefined;
    const timer = window.setInterval(() => void refresh(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [status?.running, status?.requestedAt, refresh]);

  const runAction = async (action: () => Promise<unknown>, message: string | ((result: unknown) => string)) => {
    setBusy(true);
    try {
      const result = await action();
      showToast?.(typeof message === 'function' ? message(result) : message);
      await refresh();
    } catch (requestError) {
      const message = errorText(requestError);
      setError(message);
      showToast?.(message);
    } finally {
      setBusy(false);
    }
  };

  const scanDaysValue = Number(scanDays);
  const scanDaysValid = Number.isInteger(scanDaysValue) && scanDaysValue >= 1 && scanDaysValue <= MAX_SCAN_DAYS;

  const handleAdd = () => {
    if (!channelInput.trim() || !scanDaysValid) return;
    void runAction(async () => {
      await addTelegramImportChannel(channelInput, scanDaysValue, everyDays);
      setChannelInput('');
    }, tr('admin.telegram.added'));
  };

  const updateSource = async (change: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await change();
      await refresh();
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  };

  const lastRun = status?.lastRun;
  const progress = lastRun?.progress;
  const sourceLabel = (name: string) => {
    const channel = status?.channels.find(item => item.name === name);
    if (channel?.type !== 'site') return `@${name}`;
    try {
      return new URL(channel.url || '').host;
    } catch {
      return name;
    }
  };
  const checkedCount = status?.channels.filter(channel => channel.enabled).length || 0;
  const disabled = busy || !status?.available || status.running;
  const scheduleDays = status?.scheduleDays?.length ? status.scheduleDays : SCHEDULE_DAYS;
  const frequencyOptions = scheduleDays.map(days => (
    <option key={days} value={days}>{tr(`admin.telegram.frequency.${days}`)}</option>
  ));

  return (
    <div className="space-y-5 animate-fade-in text-left">
      <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#1E293B]">{tr('admin.telegram.title')}</h3>
            <p className="text-[11px] text-gray-400 font-semibold">{tr('admin.telegram.body')}</p>
          </div>
        </div>
        {status?.running && status.step && (
          <p className="mt-3 text-xs font-bold text-[#FF7A50]">{tr(`admin.telegram.step.${status.step}`)}</p>
        )}
        {status && (
          <p className={`mt-3 text-xs font-bold ${status.agentOnline ? 'text-emerald-600' : 'text-gray-400'}`}>
            {tr(status.agentOnline ? 'admin.telegram.agentOnline' : 'admin.telegram.agentOffline')}
          </p>
        )}
        <p className="mt-2 text-[11px] text-gray-400 font-semibold">{tr('admin.telegram.scheduleHint')}</p>
        {!status?.running && status?.requestedAt && (
          <p className="mt-2 text-xs font-bold text-[#FF7A50]">
            {tr(status.agentOnline ? 'admin.telegram.startingNow' : 'admin.telegram.requested').replace('{date}', formatScanDate(status.requestedAt))}
          </p>
        )}
        {status?.available && status.telegramAvailable === false && (
          <p className="mt-2 text-xs font-semibold text-amber-600">{tr('admin.telegram.telegramMissing')}</p>
        )}
        {(error || (status && !status.available)) && (
          <p className="mt-3 text-xs font-semibold text-red-500">{error || `${tr('admin.telegram.unavailable')} ${status?.reason || ''}`}</p>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-5 space-y-4">
          <h4 className="text-sm font-extrabold text-[#1E293B]">{tr('admin.telegram.channels')}</h4>
          <div className="flex flex-wrap gap-2">
            <input
              value={channelInput}
              onChange={event => setChannelInput(event.target.value)}
              onKeyDown={event => { if (event.key === 'Enter') handleAdd(); }}
              placeholder={tr('admin.telegram.channelPlaceholder')}
              className="flex-1 min-w-[160px] h-10 px-4 rounded-full border border-gray-200 text-sm outline-none focus:border-[#FF7A50]"
            />
            <label className="h-10 pl-4 pr-1 rounded-full border border-gray-200 flex items-center gap-2 text-[11px] font-bold text-gray-500 focus-within:border-[#FF7A50]">
              {tr('admin.telegram.scanPeriod')}
              <input
                type="number"
                min={1}
                max={MAX_SCAN_DAYS}
                value={scanDays}
                onChange={event => setScanDays(event.target.value)}
                onKeyDown={event => { if (event.key === 'Enter') handleAdd(); }}
                aria-invalid={!scanDaysValid}
                className={`w-14 h-8 text-center text-sm font-bold rounded-full outline-none ${scanDaysValid ? 'text-[#1E293B]' : 'text-red-500'}`}
              />
              <span className="pr-3">{tr('admin.telegram.days')}</span>
            </label>
            <label className="h-10 pl-4 pr-2 rounded-full border border-gray-200 flex items-center gap-2 text-[11px] font-bold text-gray-500 focus-within:border-[#FF7A50]">
              {tr('admin.telegram.frequencyLabel')}
              <select
                value={everyDays}
                onChange={event => setEveryDays(Number(event.target.value))}
                className="h-8 text-sm font-bold text-[#1E293B] bg-transparent outline-none cursor-pointer"
              >
                {frequencyOptions}
              </select>
            </label>
            <button
              type="button"
              onClick={handleAdd}
              disabled={busy || !channelInput.trim() || !scanDaysValid}
              className="h-10 px-4 rounded-full bg-[#1E293B] text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {tr('admin.telegram.add')}
            </button>
            <button
              type="button"
              onClick={() => void runAction(startTelegramImport, result => tr(result === 'queued' ? 'admin.telegram.queued' : 'admin.telegram.started'))}
              disabled={disabled || !checkedCount || Boolean(status?.requestedAt)}
              title={checkedCount ? undefined : tr('admin.telegram.nothingChecked')}
              className="h-10 px-4 rounded-full bg-[#FF7A50] text-white text-xs font-extrabold flex items-center gap-1.5 hover:bg-[#F0693F] transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className={`w-4 h-4 ${status?.running ? 'animate-spin' : ''}`} />
              {status?.running ? tr('admin.telegram.running') : tr('admin.telegram.update')}
            </button>
            {(status?.running || status?.requestedAt) && (
              <button
                type="button"
                onClick={() => void runAction(stopTelegramImport, tr(status.running ? 'admin.telegram.stopRequested' : 'admin.telegram.requestCancelled'))}
                disabled={busy || status.stopping}
                className="h-10 px-4 rounded-full bg-[#1E293B] text-white text-xs font-extrabold flex items-center gap-1.5 hover:bg-black transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                {status.stopping ? tr('admin.telegram.stopping') : status.running ? tr('admin.telegram.stop') : tr('admin.telegram.cancelRequest')}
              </button>
            )}
          </div>
          {status?.channels.length ? (
            <ul className="divide-y divide-gray-100">
              {status.channels.map(channel => (
                <li key={channel.name} className="flex items-center gap-3 py-2.5">
                  <input
                    type="checkbox"
                    checked={channel.enabled}
                    disabled={busy || status.running}
                    onChange={event => {
                      const enabled = event.target.checked;
                      void updateSource(() => setTelegramImportChannelEnabled(channel.name, enabled));
                    }}
                    aria-label={tr('admin.telegram.enabledLabel')}
                    className="w-4 h-4 accent-[#FF7A50] shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  />
                  {channel.type === 'site'
                    ? <Globe className="w-4 h-4 text-emerald-500 shrink-0" aria-label={tr('admin.telegram.typeSite')} />
                    : <Send className="w-4 h-4 text-sky-500 shrink-0" aria-label={tr('admin.telegram.typeTelegram')} />}
                  <a
                    href={channel.url || `https://t.me/${channel.name}`}
                    target="_blank"
                    rel="noreferrer"
                    className="text-sm font-bold text-[#1E293B] hover:underline truncate max-w-[220px]"
                  >
                    {channel.type === 'site' ? siteLabel(channel.url) : `@${channel.name}`}
                  </a>
                  <span className="flex flex-col text-[11px] text-gray-400 font-semibold leading-tight">
                    <span>
                      {channel.scannedAt || channel.lastMessageId
                        ? `${tr('admin.telegram.posts').replace('{count}', String(channel.posts))} · ${tr('admin.telegram.period').replace('{days}', String(channel.firstScanDays))}`
                        : tr('admin.telegram.firstScan').replace('{days}', String(channel.firstScanDays))}
                    </span>
                    <span>
                      {channel.scannedAt
                        ? tr('admin.telegram.scannedAt').replace('{date}', formatScanDate(channel.scannedAt))
                        : tr('admin.telegram.notScanned')}
                      {channel.nextRunAt && ` · ${tr('admin.telegram.nextRun').replace('{date}', formatScanDate(channel.nextRunAt))}`}
                    </span>
                  </span>
                  <select
                    value={channel.everyDays || DEFAULT_EVERY_DAYS}
                    disabled={busy || status.running}
                    onChange={event => {
                      const days = Number(event.target.value);
                      void updateSource(() => setParserSourceSchedule(channel.name, days));
                    }}
                    aria-label={tr('admin.telegram.frequencyLabel')}
                    className="ml-auto h-8 px-2 rounded-full border border-gray-200 text-[11px] font-bold text-gray-500 bg-white outline-none cursor-pointer disabled:cursor-not-allowed"
                  >
                    {frequencyOptions}
                  </select>
                  {status.running || busy ? (
                    <span className="p-2 text-gray-300" aria-hidden="true"><Trash2 className="w-4 h-4" /></span>
                  ) : (
                    <Del
                      title={tr('admin.telegram.removeTitle').replace('{channel}', channel.type === 'site' ? siteLabel(channel.url) : `@${channel.name}`)}
                      message={tr('admin.telegram.removeBody')}
                      confirmLabel={tr('admin.telegram.remove')}
                      cancelLabel={tr('common.cancel')}
                      onConfirm={() => void runAction(() => removeTelegramImportChannel(channel.name), tr('admin.telegram.removed'))}
                      className="p-2 rounded-full text-gray-400 hover:text-red-500 hover:bg-red-50 transition cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Del>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-gray-400 font-semibold">{tr('admin.telegram.empty')}</p>
          )}
        </div>

        <div className="bg-white rounded-3xl border border-gray-100 shadow-sm p-5 space-y-3">
          <h4 className="text-sm font-extrabold text-[#1E293B]">{tr('admin.telegram.lastRun')}</h4>
          {!lastRun ? (
            <p className="text-xs text-gray-400 font-semibold">{tr('admin.telegram.never')}</p>
          ) : (
            <>
              <p className={`text-xs font-bold ${lastRun.ok === false ? 'text-red-500' : 'text-emerald-600'}`}>
                {new Date(lastRun.startedAt).toLocaleString()} · {lastRun.ok === false
                  ? lastRun.error === STOPPED_BY_ADMIN
                    ? tr('admin.telegram.stopped')
                    : `${tr('admin.telegram.failed')}: ${lastRun.error || ''}`
                  : lastRun.finishedAt ? tr('admin.telegram.success') : tr('admin.telegram.running')}
              </p>
              {lastRun.ok && lastRun.error && (
                <p className="text-xs font-semibold text-amber-600">{tr('admin.telegram.geminiLimit')}</p>
              )}
              {status?.running && progress && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs font-bold text-[#1E293B]">
                    <span>{tr(`admin.telegram.phase.${progress.phase}`)}</span>
                    <span>{progress.done} / {progress.total}</span>
                  </div>
                  <div className="h-2 rounded-full bg-[#F4F7F6] overflow-hidden">
                    <div
                      className="h-full bg-[#FF7A50] transition-all"
                      style={{ width: `${progress.total ? Math.min(100, (progress.done / progress.total) * 100) : 0}%` }}
                    />
                  </div>
                </div>
              )}
              {(lastRun.summary || progress) && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {SECTIONS.map(section => (
                    <div key={section} className="rounded-2xl bg-[#F4F7F6] p-3">
                      <div className="text-lg font-extrabold text-[#1E293B]">{(lastRun.summary || progress)?.created[section] || 0}</div>
                      <div className="text-[11px] font-semibold text-gray-500">{tr(`admin.telegram.section.${section}`)}</div>
                    </div>
                  ))}
                </div>
              )}
              {lastRun.summary && (
                <p className="text-[11px] text-gray-500 font-semibold">
                  {tr('admin.telegram.reposts')}: {lastRun.summary.reposts} · {tr('admin.telegram.duplicatesRemoved')}: {lastRun.summary.removed || 0}
                  {' · '}{tr('admin.telegram.skipped')}: {lastRun.summary.skipped}
                  {' · '}{tr('admin.telegram.photoErrors')}: {lastRun.summary.photoErrors} · {tr('admin.telegram.uploadErrors')}: {lastRun.summary.failed}
                </p>
              )}
              {progress && Object.keys(progress.sources).length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] font-semibold text-gray-600">
                    <thead>
                      <tr className="text-left text-gray-400">
                        <th className="py-1 pr-3">{tr('admin.telegram.col.source')}</th>
                        <th className="py-1 pr-3 text-right">{tr('admin.telegram.col.collected')}</th>
                        <th className="py-1 pr-3 text-right">{tr('admin.telegram.col.total')}</th>
                        <th className="py-1 pr-3 text-right">{tr('admin.telegram.col.waiting')}</th>
                        <th className="py-1 pr-3 text-right">{tr('admin.telegram.col.rejected')}</th>
                        <th className="py-1 text-right">{tr('admin.telegram.col.listings')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(Object.entries(progress.sources) as Array<[string, TelegramImportSourceProgress]>).map(([name, item]) => (
                        <tr key={name} className="border-t border-gray-100">
                          <td className="py-1 pr-3 font-bold text-[#1E293B] break-all">{sourceLabel(name)}</td>
                          <td className="py-1 pr-3 text-right">{item.collected}</td>
                          <td className="py-1 pr-3 text-right">{item.total}</td>
                          <td className="py-1 pr-3 text-right">{item.waiting}</td>
                          <td className="py-1 pr-3 text-right">{item.rejected}</td>
                          <td className="py-1 text-right text-emerald-600">{item.listings}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-2 text-[11px] text-gray-400 font-semibold">{tr('admin.telegram.bufferHint')}</p>
                </div>
              )}
              <p className="text-[11px] text-gray-400 font-semibold">{tr('admin.telegram.moderationHint')}</p>
            </>
          )}
        </div>
      </div>

      {!!status?.log.length && (
        <div className="bg-[#0F172A] rounded-3xl p-5">
          <h4 className="text-sm font-extrabold text-white mb-3">{tr('admin.telegram.log')}</h4>
          <pre className="text-[11px] leading-relaxed text-slate-300 max-h-80 overflow-auto whitespace-pre-wrap">
            {status.log.join('\n')}
          </pre>
        </div>
      )}
    </div>
  );
}
