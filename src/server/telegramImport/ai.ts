// Free-tier LLM chain for the parser: Gemini models first, then Groq, then Cloudflare Workers AI.
// A provider that answers 429 (daily quota used up) is skipped for a while; when every provider is skipped,
// AiQuotaExhausted ends the AI step and the rest of the posts waits for the next run.
import { GoogleGenAI } from '@google/genai';
import { FieldValue } from 'firebase-admin/firestore';
import { trackGeminiCall } from '../geminiUsage';
import { adminDb } from '../firebaseAdmin';

export type LogFn = (line: string) => void;
// Throws ImportStopped when the admin pressed Stop.
export type StopCheck = () => Promise<void>;

export class ImportStopped extends Error {}
export class AiQuotaExhausted extends Error {}

type Provider = {
  id: string;
  ask: (prompt: string) => Promise<string>;
};

const GEMINI_MODEL = process.env.TELEGRAM_IMPORT_GEMINI_MODEL || 'gemini-flash-latest';
const GEMINI_FALLBACK_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-flash-lite-latest'];
const GROQ_MODEL = process.env.PARSER_GROQ_MODEL || 'openai/gpt-oss-120b';
const CLOUDFLARE_MODEL = process.env.PARSER_CLOUDFLARE_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast';
const ATTEMPTS = 40;
const QUOTA_COOLDOWN_MS = 10 * 60 * 1000;
const quotaBlockedUntil = new Map<string, number>();

// Workers AI's free daily allocation is shared by the whole Cloudflare account (the Portuguese trainer uses it
// too), so the parser takes at most this many requests a day. Counted in telegram_import/usage, by UTC day
// (Cloudflare resets the allocation at 00:00 UTC).
const CLOUDFLARE_DAILY_LIMIT = Number(process.env.PARSER_CLOUDFLARE_DAILY_LIMIT || 20);
const USAGE = adminDb.collection('telegram_import').doc('usage');
const utcDay = () => new Date().toISOString().slice(0, 10);
const nextUtcDay = () => Date.parse(`${utcDay()}T00:00:00Z`) + 86_400_000;

// Takes one request from today's Cloudflare budget; false when it is used up.
const takeCloudflareRequest = () => adminDb.runTransaction(async transaction => {
  const usage = (await transaction.get(USAGE)).data() || {};
  const used = usage.cloudflareDay === utcDay() ? Number(usage.cloudflareRequests || 0) : 0;
  if (used >= CLOUDFLARE_DAILY_LIMIT) return false;
  transaction.set(USAGE, used
    ? { cloudflareRequests: FieldValue.increment(1) }
    : { cloudflareDay: utcDay(), cloudflareRequests: 1 }, { merge: true });
  return true;
});

class DailyCapReached extends Error {}
// Providers with a bad key or a removed model (401, 403, 404) are left out until the next run.
const brokenProviders = new Set<string>();

// Groq and Workers AI JSON modes return an object, so the array is asked inside {"items": [...]}.
const OBJECT_WRAP_NOTE = '\n\nReturn ONLY JSON: an object {"items": [ ...the array described above... ]}.';

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const geminiProvider = (model: string): Provider => ({
  id: model,
  ask: async prompt => {
    const apiKey = process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY || '';
    const ai = new GoogleGenAI({ apiKey });
    const response = await trackGeminiCall(model, () => ai.models.generateContent({
      model,
      contents: prompt,
      config: { responseMimeType: 'application/json', temperature: 0.1 }
    }));
    return response.text || '';
  }
});

const groqProvider: Provider = {
  id: `groq:${GROQ_MODEL}`,
  ask: async prompt => {
    const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY?.trim()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: GROQ_MODEL,
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: prompt + OBJECT_WRAP_NOTE }]
      })
    });
    const payload: any = await response.json().catch(() => null);
    // A rejected JSON answer still comes back as failed_generation: try to use it, else retry elsewhere.
    if (payload?.error?.code === 'json_validate_failed') {
      if (payload.error.failed_generation) return String(payload.error.failed_generation);
      throw new SyntaxError('Groq: invalid JSON answer');
    }
    if (!response.ok) throw new HttpError(response.status, payload?.error?.message || `Groq ${response.status}`);
    return payload?.choices?.[0]?.message?.content || '';
  }
};

const cloudflareProvider: Provider = {
  id: `cloudflare:${CLOUDFLARE_MODEL}`,
  ask: async prompt => {
    if (!(await takeCloudflareRequest())) throw new DailyCapReached(`parser limit of ${CLOUDFLARE_DAILY_LIMIT} requests a day`);
    const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '';
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/${CLOUDFLARE_MODEL}`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN?.trim()}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          temperature: 0.1,
          max_tokens: 8000,
          response_format: { type: 'json_object' },
          messages: [{ role: 'user', content: prompt + OBJECT_WRAP_NOTE }]
        })
      }
    );
    const payload: any = await response.json().catch(() => null);
    // Workers AI reports the used-up daily allocation as code 4006, sometimes with status 400.
    const quota = payload?.errors?.some((error: any) => Number(error?.code) === 4006);
    if (!response.ok || quota) {
      throw new HttpError(quota ? 429 : response.status, payload?.errors?.[0]?.message || `Workers AI ${response.status}`);
    }
    const result = payload?.result?.response;
    return typeof result === 'string' ? result : JSON.stringify(result ?? '');
  }
};

const providers = (): Provider[] => {
  const list: Provider[] = [];
  if (process.env.GEMINI_API_KEY || process.env.VITE_GEMINI_API_KEY) {
    [GEMINI_MODEL, ...GEMINI_FALLBACK_MODELS.filter(model => model !== GEMINI_MODEL)]
      .forEach(model => list.push(geminiProvider(model)));
  }
  if (process.env.GROQ_API_KEY?.trim()) list.push(groqProvider);
  if (process.env.CLOUDFLARE_ACCOUNT_ID?.trim() && process.env.CLOUDFLARE_API_TOKEN?.trim()) list.push(cloudflareProvider);
  return list;
};

// Model answers may come wrapped ({"items": [...]}) or inside ```json fences.
const parseAnswer = (text: string): unknown => {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const value = JSON.parse(trimmed);
  if (value && !Array.isArray(value) && typeof value === 'object') {
    const arrays = Object.values(value).filter(Array.isArray);
    if (arrays.length === 1) return arrays[0];
  }
  return value;
};

export const askModel = async (prompt: string, log: LogFn, checkStop: StopCheck): Promise<unknown> => {
  const all = providers();
  if (!all.length) throw new Error('No AI provider is configured: set GEMINI_API_KEY, GROQ_API_KEY or Cloudflare Workers AI keys.');
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    await checkStop();
    const usable = all.filter(provider => !brokenProviders.has(provider.id));
    if (!usable.length) throw new Error('No AI provider works: check the API keys (GEMINI_API_KEY, GROQ_API_KEY, Cloudflare).');
    const ready = usable.filter(provider => (quotaBlockedUntil.get(provider.id) || 0) < Date.now());
    if (!ready.length) throw new AiQuotaExhausted('Daily limit reached on all AI providers.');
    // The first ready provider is preferred; an overloaded one (503) hands the next attempt to the next provider.
    const provider = ready[attempt % ready.length];
    try {
      return parseAnswer(await provider.ask(prompt));
    } catch (error: any) {
      if (error instanceof DailyCapReached) {
        quotaBlockedUntil.set(provider.id, nextUtcDay());
        log(`  ${provider.id}: ${error.message} used, skipped until tomorrow`);
        continue;
      }
      const status = Number(error?.status ?? error?.code);
      if (status === 429) {
        quotaBlockedUntil.set(provider.id, Date.now() + QUOTA_COOLDOWN_MS);
        log(`  ${provider.id}: limit reached, skipped for ${QUOTA_COOLDOWN_MS / 60_000} min`);
        continue;
      }
      if ([401, 403, 404].includes(status)) {
        brokenProviders.add(provider.id);
        log(`  ${provider.id}: ${status} ${error?.message || ''}, left out for this run`);
        continue;
      }
      const retryable = [400, 500, 502, 503, 504].includes(status) || error instanceof SyntaxError || !status;
      if (!retryable || attempt === ATTEMPTS - 1) throw error;
      const wait = Math.min(10 * (Math.floor(attempt / ready.length) + 1), 60);
      log(`  ${provider.id} ${status || error?.name || 'error'}, retry in ${wait}s`);
      await sleep(wait * 1000);
    }
  }
  throw new Error('AI: too many retries');
};
