// Web page sources of the parser. The admin gives the address of a page with a list of listings
// (a category page, a board, a feed). Each run reads that page, follows links to listing pages on the same site
// that were not seen yet and turns every page into a post: title + text + images. No AI is used here.
import { createHash } from 'node:crypto';
import type { LogFn, TelegramPost } from './extract';

const MAX_NEW_PAGES_PER_SCAN = 25;
const MAX_TEXT = 4000;
const MAX_IMAGES = 8;
const FETCH_TIMEOUT_MS = 20_000;
const USER_AGENT = 'Mozilla/5.0 (compatible; BaliBaseParser/1.0)';
// Links that are never listings: account, legal and navigation pages, files.
const SKIP_PATH_RE = /\/(login|logout|signin|signup|register|account|profile|cart|checkout|about|contact|privacy|terms|faq|help|search|tag|tags)(\/|$)|\.(jpe?g|png|gif|webp|svg|pdf|zip|css|js|xml)$/i;

const hash = (value: string) => createHash('sha1').update(value).digest('hex').slice(0, 12);

// Source id kept in Firestore: "site_" + host and path, safe for document ids.
export const siteSourceName = (url: URL) => `site_${(url.host + url.pathname).toLowerCase()
  .replace(/^www\./, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')}`.slice(0, 80);

export const parseSiteUrl = (raw: string): URL | null => {
  const value = raw.trim();
  if (!value) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
    if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) return null;
    // Local and private addresses are refused: the server must not be used to read its own network.
    if (/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|0\.|\[)/i.test(url.hostname)) return null;
    url.hash = '';
    return url;
  } catch {
    return null;
  }
};

const fetchHtml = async (url: string) => {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' },
    redirect: 'follow',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const type = response.headers.get('content-type') || '';
  if (!type.includes('html')) throw new Error(`not an HTML page (${type || 'unknown type'})`);
  return response.text();
};

const decodeEntities = (text: string) => text
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;|&apos;/gi, "'")
  .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
  .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));

const meta = (html: string, name: string) => {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i');
  const tag = html.match(re)?.[0] || '';
  return decodeEntities(tag.match(/content=["']([^"']*)["']/i)?.[1] || '').trim();
};

// Visible text of the main part of the page, with line breaks kept between blocks.
const pageText = (html: string) => {
  const main = html.match(/<(main|article)\b[\s\S]*?<\/\1>/i)?.[0] || html.match(/<body\b[\s\S]*<\/body>/i)?.[0] || html;
  return decodeEntities(main
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .split('\n')
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_TEXT);
};

const absolute = (href: string, base: URL) => {
  try {
    const url = new URL(decodeEntities(href), base);
    url.hash = '';
    return url;
  } catch {
    return null;
  }
};

const pageImages = (html: string, base: URL) => {
  const urls = [meta(html, 'og:image'), ...[...html.matchAll(/<img\b[^>]*>/gi)].map(match => {
    const tag = match[0];
    // Icons, logos and avatars are not listing photos.
    if (/(logo|icon|avatar|sprite|placeholder|pixel)/i.test(tag)) return '';
    return tag.match(/\b(?:data-src|src)=["']([^"']+)["']/i)?.[1] || '';
  })];
  const result: string[] = [];
  for (const raw of urls) {
    if (!raw || raw.startsWith('data:')) continue;
    const url = absolute(raw, base);
    if (!url || !/^https?:$/.test(url.protocol) || /\.svg(\?|$)/i.test(url.pathname)) continue;
    if (!result.includes(url.href)) result.push(url.href);
    if (result.length >= MAX_IMAGES) break;
  }
  return result;
};

// Links of the list page that look like listing pages: same site, deeper or different from the list page itself.
const listingLinks = (html: string, base: URL) => {
  const links: string[] = [];
  for (const match of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["']/gi)) {
    const url = absolute(match[1], base);
    if (!url || url.host !== base.host || url.href === base.href) continue;
    if (SKIP_PATH_RE.test(url.pathname) || url.pathname.split('/').filter(Boolean).length < 1) continue;
    // A listing page normally has an id or a long slug in its address.
    if (!/\d{3,}|[a-z0-9]+-[a-z0-9]+-[a-z0-9]+/i.test(url.pathname + url.search)) continue;
    if (!links.includes(url.href)) links.push(url.href);
  }
  return links;
};

const publishedDate = (html: string) => {
  const raw = meta(html, 'article:published_time') || html.match(/<time[^>]+datetime=["']([^"']+)["']/i)?.[1] || '';
  const time = Date.parse(raw);
  return Number.isFinite(time) && time <= Date.now() ? new Date(time).toISOString() : new Date().toISOString();
};

/**
 * New listing pages of one site source. `seen` holds keys of pages collected before, so a page is read once.
 * Pages older than `days` (by their published date) are skipped.
 */
export const collectSite = async (
  name: string,
  listUrl: string,
  days: number,
  seen: Set<string>,
  log: LogFn
): Promise<TelegramPost[]> => {
  const base = new URL(listUrl);
  log(`${base.host}: reading ${listUrl} ...`);
  const links = listingLinks(await fetchHtml(listUrl), base);
  const fresh = links.filter(link => !seen.has(`${name}-${hash(link)}`)).slice(0, MAX_NEW_PAGES_PER_SCAN);
  log(`  listing links: ${links.length}, new: ${fresh.length}`);
  const since = Date.now() - days * 86_400_000;
  const posts: TelegramPost[] = [];
  for (const link of fresh) {
    try {
      const url = new URL(link);
      const html = await fetchHtml(link);
      const date = publishedDate(html);
      if (Date.parse(date) < since) continue;
      const title = meta(html, 'og:title') || decodeEntities(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '').trim();
      const description = meta(html, 'og:description');
      const body = pageText(html);
      const text = [title, description && !body.includes(description) ? description : '', body]
        .filter(Boolean).join('\n').slice(0, MAX_TEXT);
      const id = hash(link);
      posts.push({
        key: `${name}-${id}`,
        channel: name,
        messageId: parseInt(id.slice(0, 8), 16),
        messageIds: [],
        photoIds: [],
        photoUrls: pageImages(html, url),
        date,
        text,
        sender: null,
        url: link,
        source: 'site'
      });
    } catch (error: any) {
      log(`  ${link}: ${error.message}`);
    }
  }
  log(`  new posts: ${posts.length}`);
  return posts;
};

// Photos of a site listing, downloaded from their URLs.
export const downloadPhotoUrls = async (urls: string[]) => {
  const files: Array<{ id: string; buffer: Buffer }> = [];
  for (const url of urls) {
    try {
      const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
      if (!response.ok || !(response.headers.get('content-type') || '').startsWith('image/')) continue;
      const buffer = Buffer.from(await response.arrayBuffer());
      // Tiny files are icons or tracking pixels.
      if (buffer.length > 8_000) files.push({ id: hash(url), buffer });
    } catch {
      // A missing photo is skipped; the listing keeps the others.
    }
  }
  return files;
};
