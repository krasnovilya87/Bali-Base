// Static pages for search engines, written into dist/ after `vite build`:
//   /ru/, /en/                               hub pages
//   /ru/housing, /ru/housing/entire_place, /ru/housing/canggu, /ru/housing/entire_place/canggu, .../page-2
//   /listing/{id}                            one page per active listing, in the language of the listing
//   /404, /adm, /robots.txt, /sitemap.xml
// The listings come from the published snapshot (a few Firestore reads). When Firestore is not available, for example
// when the daily quota is used up, they come from /seo-listings.json of the site that is online now.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import en from '../src/i18n/locales/en';
import ru from '../src/i18n/locales/ru';

const SITE = 'https://balibase.id';
const DIST = path.resolve('dist');
const PAGE_SIZE = 48;
const MIN_LISTINGS = 3; // a page with fewer listings is too thin to be indexed
const MAX_LISTINGS = 12_000; // Cloudflare accepts 20,000 files per version on the free plan
const MIN_TEXT = 60;

type Lang = 'ru' | 'en';
type Text = Record<Lang, string>;
type Item = {
  id: string; category: string; sub: string; district: string; title: string; text: string; lang: Lang;
  images: string[]; day: number; month: number; date: string; expires: string; eventDate: string; eventEnd: string;
};

const LANGS: Lang[] = ['ru', 'en'];
const dictionaries: Record<Lang, Record<string, string>> = { ru: ru as any, en: en as any };

const CATEGORIES: Record<string, Text> = {
  housing: { ru: 'Аренда жилья', en: 'Housing for rent' },
  transport: { ru: 'Аренда транспорта', en: 'Vehicle rental' },
  investments: { ru: 'Недвижимость и бизнес', en: 'Property and business for sale' },
  services: { ru: 'Услуги', en: 'Services' },
  ads: { ru: 'Купить вещи и технику', en: 'Marketplace' },
  afisha: { ru: 'Афиша событий', en: 'Events' }
};
// Names people search for; every other subcategory uses its label from the site.
const SUBCATEGORIES: Record<string, Text> = {
  entire_place: { ru: 'Аренда вилл и домов', en: 'Villas and houses for rent' },
  private_suite: { ru: 'Аренда апартаментов', en: 'Apartments for rent' },
  private_room: { ru: 'Аренда комнат', en: 'Rooms for rent' },
  scooters: { ru: 'Аренда байков и скутеров', en: 'Scooter rental' },
  motorcycles: { ru: 'Аренда мотоциклов', en: 'Motorcycle rental' },
  cars: { ru: 'Аренда автомобилей', en: 'Car rental' },
  villas: { ru: 'Купить виллу или апартаменты', en: 'Villas and apartments for sale' },
  commercial_real_estate: { ru: 'Коммерческая недвижимость', en: 'Commercial property' },
  land: { ru: 'Купить землю', en: 'Land for sale' },
  business: { ru: 'Купить готовый бизнес', en: 'Businesses for sale' }
};
const DISTRICTS_RU: Record<string, [name: string, where: string]> = {
  Canggu: ['Чангу', 'в Чангу'], Ubud: ['Убуд', 'в Убуде'], Seminyak: ['Семиньяк', 'в Семиньяке'], Kuta: ['Кута', 'в Куте'],
  Sanur: ['Санур', 'в Сануре'], Uluwatu: ['Улувату', 'в Улувату'], 'Nusa Dua': ['Нуса-Дуа', 'в Нуса-Дуа'],
  Jimbaran: ['Джимбаран', 'в Джимбаране'], Amed: ['Амед', 'в Амеде'], Kintamani: ['Кинтамани', 'в Кинтамани'],
  Lovina: ['Ловина', 'в Ловине'], Ungasan: ['Унгасан', 'в Унгасане'], Denpasar: ['Денпасар', 'в Денпасаре'],
  Kerobokan: ['Керобокан', 'в Керобокане'], Seseh: ['Сесех', 'в Сесехе'],
  'Gili Trawangan': ['Гили-Траванган', 'на Гили-Траванган'], 'Gili Meno': ['Гили-Мено', 'на Гили-Мено'],
  'Gili Air': ['Гили-Эйр', 'на Гили-Эйр'], 'Nusa Penida': ['Нуса-Пенида', 'на Нуса-Пениде'],
  Lembongan: ['Лембонган', 'на Лембонгане'], Ceningan: ['Ченинган', 'на Ченингане']
};
const UI = {
  ru: {
    home: 'Главная', inBali: 'на Бали', open: 'Открыть в Bali Base', contact: 'Связаться с автором', all: 'Все объявления',
    districts: 'Районы', kinds: 'Разделы', fresh: 'Новые объявления', day: 'в день', month: 'в месяц', next: 'Дальше', prev: 'Назад',
    page: 'страница', similar: 'Похожие объявления', updated: 'Опубликовано', event: 'Дата', languages: 'English',
    hubTitle: 'Бали: аренда жилья и байков, услуги, маркет и афиша', brand: 'Объявления Бали напрямую от владельцев',
    hubText: 'Bali Base собирает объявления о Бали в одном месте: виллы, апартаменты и комнаты, байки и автомобили, услуги, вещи с рук, недвижимость и события. Вы связываетесь с автором объявления напрямую.'
  },
  en: {
    home: 'Home', inBali: 'in Bali', open: 'Open in Bali Base', contact: 'Contact the author', all: 'All listings',
    districts: 'Areas', kinds: 'Categories', fresh: 'New listings', day: 'per day', month: 'per month', next: 'Next', prev: 'Previous',
    page: 'page', similar: 'Similar listings', updated: 'Published', event: 'Date', languages: 'Русский',
    hubTitle: 'Bali rentals, scooters, services, marketplace and events', brand: 'Bali listings directly from owners',
    hubText: 'Bali Base brings Bali listings together: villas, apartments and rooms, scooters and cars, services, second-hand goods, property and events. You contact the author of a listing directly.'
  }
} satisfies Record<Lang, Record<string, string>>;

// ---------------------------------------------------------------- listings

const districtName = (value: unknown) => {
  const name = String(value || '').trim().toLowerCase().replace(/[_\s]+/g, ' ').replace(/^jimburan$/, 'jimbaran');
  return name.replace(/(^|\s)\S/g, letter => letter.toUpperCase());
};

// Contacts stay in the app: phones and usernames of private people must not end up in search results.
const withoutContacts = (text: string) => text
  .replace(/(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me|wa\.me|api\.whatsapp\.com|instagram\.com)\/\S*/gi, '')
  .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '')
  .replace(/(^|[^\w])@[a-z_][\w.]{3,}/gi, '$1')
  .replace(/(?:\+\s?\d|\b0\s?8\d|\b62[\s-]?8|\b[78][\s(-]*9\d{2})[\d\s().-]{6,}\d/g, '')
  .replace(/[ \t]+/g, ' ')
  .replace(/\n{3,}/g, '\n\n')
  .trim();

const number = (value: unknown) => (Number.isFinite(Number(value)) && Number(value) > 0 ? Math.round(Number(value)) : 0);

const toItem = (listing: any): Item | null => {
  const category = listing.category === 'market' ? 'ads' : listing.category;
  if (!CATEGORIES[category] || (listing.status && listing.status !== 'active') || !/^[\w-]{1,120}$/.test(listing.id || '')) return null;
  const title = withoutContacts(String(listing.title || '')).replace(/\s+/g, ' ').slice(0, 120);
  const text = withoutContacts(String(listing.description || '')).slice(0, 5000);
  if (!title || text.length < MIN_TEXT) return null;
  const attributes = listing.classifiedAttributes || {};
  return {
    id: listing.id, category, sub: String(listing.subCategory || ''), district: districtName(listing.district), title, text,
    lang: /[а-яё]/i.test(text) ? 'ru' : 'en',
    images: (Array.isArray(listing.images) ? listing.images : []).filter((url: unknown) => /^https:\/\//.test(String(url))).slice(0, 8),
    day: number(listing.pricePerDay), month: number(listing.pricePerMonth),
    date: String(listing.sourcePublishedAt || listing.createdAt || ''),
    expires: String(listing.expirationDate || ''),
    eventDate: String(attributes.afisha_event_date || ''), eventEnd: String(attributes.afisha_event_end_date || '')
  };
};

const readSnapshot = async (): Promise<Item[]> => {
  const config = JSON.parse(readFileSync('firebase-applet-config.json', 'utf8'));
  const key = process.env.VITE_FIREBASE_API_KEY || process.env.FIREBASE_API_KEY || config.apiKey;
  const base = `https://firestore.googleapis.com/v1/projects/${config.projectId}/databases/${config.firestoreDatabaseId || '(default)'}/documents/listing_snapshot`;
  const read = async (id: string) => {
    const response = await fetch(`${base}/${id}?key=${key}`, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`Firestore answered ${response.status}`);
    return (await response.json()).fields;
  };
  const meta = await read('meta');
  const parts: Buffer[] = [];
  for (let index = 0; index < Number(meta.parts.integerValue); index += 1) {
    parts.push(Buffer.from((await read(`${meta.version.stringValue}-${index}`)).data.bytesValue, 'base64'));
  }
  const collections: Record<string, any[]> = JSON.parse(gunzipSync(Buffer.concat(parts)).toString('utf8'));
  return Object.values(collections).flat().map(toItem).filter((item): item is Item => item !== null);
};

const readPublished = async (): Promise<Item[]> => {
  const response = await fetch(`${SITE}/seo-listings.json`, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) throw new Error('the site has no seo-listings.json yet');
  return response.json();
};

const loadItems = async () => {
  for (const [name, read] of [['snapshot', readSnapshot], ['published pages', readPublished]] as const) {
    try {
      const items = await read();
      if (!items.length) throw new Error('no listings');
      console.log(`[seo] ${items.length} listings from the ${name}`);
      return items;
    } catch (error) {
      console.warn(`[seo] ${name} not available: ${error instanceof Error ? error.message : error}`);
    }
  }
  console.warn('[seo] building without listing pages');
  return [];
};

// ---------------------------------------------------------------- html

const esc = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const jsonLd = (data: object) => `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
const cut = (text: string, length: number) => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length <= length ? line : `${line.slice(0, length - 1).replace(/\s+\S*$/, '')}…`;
};
const slug = (value: string) => value.toLowerCase().replace(/\s+/g, '-');
const idr = (value: number) => `Rp ${String(value).replace(/\B(?=(\d{3})+$)/g, ' ')}`;
const isRent = (item: { category: string }) => item.category === 'housing' || item.category === 'transport';
const day = (value: string) => (Number.isFinite(Date.parse(value)) ? new Date(value).toISOString().slice(0, 10) : '');

const priceOf = (item: Item, lang: Lang) => {
  if (!isRent(item)) return item.day ? idr(item.day) : '';
  if (item.month) return `${idr(item.month)} ${UI[lang].month}`;
  return item.day ? `${idr(item.day)} ${UI[lang].day}` : '';
};
const districtIn = (district: string, lang: Lang) => {
  if (!district) return UI[lang].inBali;
  if (lang === 'en') return `in ${district}, Bali`;
  return DISTRICTS_RU[district] ? `${DISTRICTS_RU[district][1]}, Бали` : `${district}, Бали`;
};
const districtLabel = (district: string, lang: Lang) => (lang === 'ru' && DISTRICTS_RU[district]?.[0]) || district;
const subLabel = (sub: string, lang: Lang) => SUBCATEGORIES[sub]?.[lang] || dictionaries[lang][`subcategory.${sub}`] || '';
// "Other" says nothing to a searcher.
const hasSubPage = (sub: string) => Boolean(subLabel(sub, 'ru') && subLabel(sub, 'en')) && !/(^other_|_other$)/.test(sub);

const STYLE = `*{box-sizing:border-box}body{margin:0;background:#F4F7F6;color:#1e293b;font:16px/1.6 system-ui,-apple-system,"Segoe UI",sans-serif}a{color:#2f7d69;text-decoration:none}a:hover{color:#E05A30}
header,main,footer{max-width:1100px;margin:0 auto;padding:16px}header{display:flex;justify-content:space-between;align-items:center}.brand{font-weight:800;font-size:20px;color:#1e293b}
h1{font-size:clamp(26px,4vw,38px);line-height:1.2;margin:8px 0 12px}h2{font-size:21px;margin:32px 0 12px}.crumbs,.muted,footer{font-size:14px;color:#5f6978}.links{display:flex;flex-wrap:wrap;gap:8px 18px;padding:0;margin:0;list-style:none}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:16px}.card{display:block;background:#fff;border:1px solid #E5E7EB;border-radius:16px;overflow:hidden;color:inherit}.card img{display:block;width:100%;height:160px;object-fit:cover}.card div{padding:12px 14px}.card b{display:block;line-height:1.35}
.price{font-size:22px;font-weight:700;margin:8px 0}.photos{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin:16px 0}.photos img{width:100%;height:260px;object-fit:cover;border-radius:14px}.text{white-space:pre-line;overflow-wrap:anywhere;max-width:75ch}
.button{display:inline-block;margin:16px 0;padding:12px 22px;border-radius:12px;background:#FF7A50;color:#1e293b;font-weight:700}.button:hover{background:#E05A30;color:#1e293b}`;

type Page = {
  url: string; lang: Lang; title: string; description: string; body: string; data?: object[]; image?: string;
  alternates?: Partial<Record<Lang, string>>; noindex?: boolean; switchTo?: string;
};

const written = new Set<string>();
const write = (file: string, content: string) => {
  const target = path.join(DIST, file);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, content);
  written.add(file);
};

const render = (page: Page) => {
  const other: Lang = page.lang === 'ru' ? 'en' : 'ru';
  const links = Object.entries(page.alternates || {}).map(([lang, url]) => `<link rel="alternate" hreflang="${lang}" href="${SITE}${url}" />`);
  if (page.alternates?.en) links.push(`<link rel="alternate" hreflang="x-default" href="${SITE}${page.alternates.en}" />`);
  const image = page.image || `${SITE}/assets/images/site/og-cover.jpg`;
  return `<!doctype html>
<html lang="${page.lang}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(page.title)}</title>
<meta name="description" content="${esc(page.description)}" />
${page.noindex ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${SITE}${page.url}" />`}
${links.join('\n')}
<meta property="og:type" content="website" /><meta property="og:site_name" content="Bali Base" />
<meta property="og:title" content="${esc(page.title)}" /><meta property="og:description" content="${esc(page.description)}" />
<meta property="og:url" content="${SITE}${page.url}" /><meta property="og:image" content="${esc(image)}" />
<meta name="twitter:card" content="summary_large_image" />
<link rel="icon" type="image/webp" href="/assets/images/site/favicon.webp" />
<style>${STYLE}</style>
${(page.data || []).map(jsonLd).join('\n')}
</head>
<body>
<header><a class="brand" href="/${page.lang}/">Bali Base</a><a href="${page.alternates?.[other] || `/${other}/`}" hreflang="${other}">${UI[page.lang].languages}</a></header>
<main>
${page.body}
</main>
<footer><ul class="links">${Object.keys(CATEGORIES).filter(id => written.has(`${page.lang}/${id}.html`) || sections.has(id)).map(id => `<li><a href="/${page.lang}/${id}">${CATEGORIES[id][page.lang]}</a></li>`).join('')}<li><a href="/faq">FAQ</a></li></ul><p>© Bali Base</p></footer>
</body>
</html>
`;
};

const breadcrumbs = (lang: Lang, trail: { name: string; url: string }[]) => {
  const items = [{ name: UI[lang].home, url: `/${lang}/` }, ...trail];
  return {
    html: `<nav class="crumbs">${items.map((item, index) => (index === items.length - 1 ? esc(item.name) : `<a href="${item.url}">${esc(item.name)}</a>`)).join(' › ')}</nav>`,
    data: {
      '@context': 'https://schema.org', '@type': 'BreadcrumbList',
      itemListElement: items.map((item, index) => ({ '@type': 'ListItem', position: index + 1, name: item.name, item: SITE + item.url }))
    }
  };
};

const card = (item: Item, lang: Lang) => `<a class="card" href="/listing/${item.id}">${item.images[0] ? `<img src="${esc(item.images[0])}" alt="${esc(item.title)}" loading="lazy" />` : ''}<div><b>${esc(item.title)}</b>${priceOf(item, lang) ? `<span>${priceOf(item, lang)}</span><br />` : ''}<span class="muted">${esc(districtLabel(item.district, lang) || 'Bali')}</span></div></a>`;
const linkList = (links: { name: string; url: string; count?: number }[]) =>
  `<ul class="links">${links.map(link => `<li><a href="${link.url}">${esc(link.name)}</a>${link.count ? ` <span class="muted">${link.count}</span>` : ''}</li>`).join('')}</ul>`;

// ---------------------------------------------------------------- pages

type Section = { path: string; category: string; sub: string; district: string; items: Item[] };

const now = Date.now();
const loaded = (await loadItems())
  .filter(item => {
    const end = Date.parse(item.expires);
    return !(item.category === 'afisha' && Number.isFinite(end) && end <= now);
  })
  .sort((a, b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
// The same post is often repeated: search engines need one copy.
const seen = new Set<string>();
const items = loaded.filter(item => {
  const key = `${item.title}|${item.text.slice(0, 300)}`.toLowerCase();
  return !seen.has(key) && Boolean(seen.add(key));
}).slice(0, MAX_LISTINGS);

const sections = new Map<string, Section>();
const addTo = (category: string, sub: string, district: string, item: Item) => {
  const url = [category, sub, district && slug(district)].filter(Boolean).join('/');
  if (!sections.has(url)) sections.set(url, { path: url, category, sub, district, items: [] });
  sections.get(url)!.items.push(item);
};
for (const item of items) {
  const sub = hasSubPage(item.sub) ? item.sub : '';
  const district = /^[a-z ]+$/i.test(item.district) ? item.district : '';
  addTo(item.category, '', '', item);
  if (sub) addTo(item.category, sub, '', item);
  if (district && isRent(item)) {
    addTo(item.category, '', district, item);
    if (sub) addTo(item.category, sub, district, item);
  }
}
for (const [url, section] of sections) {
  if (section.items.length < MIN_LISTINGS) sections.delete(url);
}

const sectionName = (section: Section, lang: Lang) =>
  `${section.sub ? subLabel(section.sub, lang) : CATEGORIES[section.category][lang]} ${districtIn(section.district, lang)}`;
const sitemap: { url: string; date?: string; alternates?: Partial<Record<Lang, string>> }[] = [{ url: '/' }];

const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const sectionIntro = (section: Section, lang: Lang) => {
  const monthly = section.items.map(item => item.month).filter(Boolean);
  const daily = section.items.map(item => item.day).filter(Boolean);
  const count = section.items.length;
  const sentences = [lang === 'ru' ? `${sectionName(section, lang)}: объявлений — ${count}.` : `${sectionName(section, lang)}: ${count} listings.`];
  if (isRent(section)) {
    if (monthly.length >= MIN_LISTINGS) sentences.push(lang === 'ru' ? `Средняя цена — ${idr(median(monthly))} в месяц.` : `Typical price: ${idr(median(monthly))} per month.`);
    else if (daily.length >= MIN_LISTINGS) sentences.push(lang === 'ru' ? `Средняя цена — ${idr(median(daily))} в день.` : `Typical price: ${idr(median(daily))} per day.`);
  }
  sentences.push(lang === 'ru' ? 'Связь с автором объявления напрямую.' : 'Contact the author directly.');
  return sentences.join(' ');
};

for (const section of sections.values()) {
  const pages = Math.ceil(section.items.length / PAGE_SIZE);
  const children = [...sections.values()].filter(other => other.category === section.category && other !== section);
  for (const lang of LANGS) {
    const name = sectionName(section, lang);
    const intro = sectionIntro(section, lang);
    const trail = [{ name: CATEGORIES[section.category][lang], url: `/${lang}/${section.category}` }];
    if (section.sub) trail.push({ name: subLabel(section.sub, lang), url: `/${lang}/${section.category}/${section.sub}` });
    if (section.district) trail.push({ name: districtLabel(section.district, lang), url: `/${lang}/${section.path}` });
    const crumbs = breadcrumbs(lang, trail);
    const kinds = children.filter(other => other.sub && other.sub !== section.sub && other.district === section.district)
      .map(other => ({ name: subLabel(other.sub, lang), url: `/${lang}/${other.path}`, count: other.items.length }));
    const areas = children.filter(other => other.district && other.district !== section.district && other.sub === section.sub)
      .sort((a, b) => b.items.length - a.items.length)
      .map(other => ({ name: districtLabel(other.district, lang), url: `/${lang}/${other.path}`, count: other.items.length }));
    const appUrl = `/?section=${section.category}${section.sub ? `&amp;sub=${section.sub}` : ''}&amp;lang=${lang}`;

    for (let page = 1; page <= pages; page += 1) {
      const urlOf = (value: number, language: Lang = lang) => `/${language}/${section.path}${value > 1 ? `/page-${value}` : ''}`;
      const alternates = { ru: urlOf(page, 'ru'), en: urlOf(page, 'en') };
      const shown = section.items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
      const suffix = page > 1 ? ` — ${UI[lang].page} ${page}` : '';
      write(`${urlOf(page).slice(1)}.html`, render({
        url: urlOf(page), lang, alternates,
        title: `${name}${suffix} | Bali Base`,
        description: cut(intro + (page > 1 ? ` ${UI[lang].page} ${page}.` : ''), 160),
        data: [crumbs.data, {
          '@context': 'https://schema.org', '@type': 'ItemList', name,
          itemListElement: shown.map((item, index) => ({ '@type': 'ListItem', position: (page - 1) * PAGE_SIZE + index + 1, url: `${SITE}/listing/${item.id}` }))
        }],
        body: `${crumbs.html}
<h1>${esc(name)}${suffix}</h1>
<p>${esc(intro)}</p>
<a class="button" href="${appUrl}">${UI[lang].open}</a>
${kinds.length ? `<h2>${UI[lang].kinds}</h2>${linkList(kinds)}` : ''}
${areas.length ? `<h2>${UI[lang].districts}</h2>${linkList(areas)}` : ''}
<h2>${UI[lang].all}</h2>
<div class="grid">${shown.map(item => card(item, lang)).join('\n')}</div>
<p>${page > 1 ? `<a href="${urlOf(page - 1)}">← ${UI[lang].prev}</a> ` : ''}${page < pages ? `<a href="${urlOf(page + 1)}">${UI[lang].next} →</a>` : ''}</p>`
      }));
      sitemap.push({ url: urlOf(page), date: day(shown[0].date), alternates });
    }
  }
}

for (const lang of LANGS) {
  const url = `/${lang}/`;
  const alternates = { ru: '/ru/', en: '/en/' };
  const groups = Object.keys(CATEGORIES).filter(id => sections.has(id)).map(id => {
    const links = [...sections.values()].filter(section => section.category === id && section.path !== id && (!section.sub || !section.district))
      .sort((a, b) => b.items.length - a.items.length)
      .map(section => ({ name: section.sub ? subLabel(section.sub, lang) : districtLabel(section.district, lang), url: `/${lang}/${section.path}`, count: section.items.length }));
    return `<h2><a href="/${lang}/${id}">${esc(CATEGORIES[id][lang])} ${UI[lang].inBali}</a></h2>${linkList(links)}`;
  });
  write(`${lang}/index.html`, render({
    url, lang, alternates,
    title: `${UI[lang].hubTitle} | Bali Base`,
    description: cut(UI[lang].hubText, 160),
    body: `<h1>${esc(UI[lang].brand)}</h1>
<p>${esc(UI[lang].hubText)}</p>
<a class="button" href="/?lang=${lang}">${UI[lang].open}</a>
${groups.join('\n')}
${items.length ? `<h2>${UI[lang].fresh}</h2><div class="grid">${items.slice(0, 24).map(item => card(item, lang)).join('\n')}</div>` : ''}`
  }));
  sitemap.push({ url, alternates });
}

for (const item of items) {
  const { lang } = item;
  const url = `/listing/${item.id}`;
  const parent = [`${item.category}/${item.sub}/${slug(item.district)}`, `${item.category}/${item.sub}`, item.category]
    .map(key => sections.get(key)).find(Boolean);
  const price = priceOf(item, lang);
  const crumbs = breadcrumbs(lang, [...(parent ? [{ name: sectionName(parent, lang), url: `/${lang}/${parent.path}` }] : []), { name: item.title, url }]);
  const data: object[] = [crumbs.data];
  if (item.category === 'afisha' && item.eventDate) {
    data.push({
      '@context': 'https://schema.org', '@type': 'Event', name: item.title, description: cut(item.text, 500), startDate: item.eventDate,
      ...(item.eventEnd ? { endDate: item.eventEnd } : {}), ...(item.images.length ? { image: item.images } : {}),
      location: { '@type': 'Place', name: item.district || 'Bali', address: { '@type': 'PostalAddress', addressLocality: item.district || 'Bali', addressRegion: 'Bali', addressCountry: 'ID' } }
    });
  } else if (price && item.category !== 'afisha') {
    const amount = isRent(item) && item.month ? item.month : item.day;
    data.push({
      '@context': 'https://schema.org', '@type': item.category === 'services' ? 'Service' : 'Product', name: item.title, description: cut(item.text, 500),
      ...(item.images.length ? { image: item.images } : {}),
      offers: {
        '@type': 'Offer', url: SITE + url, price: amount, priceCurrency: 'IDR', availability: 'https://schema.org/InStock',
        ...(isRent(item) ? { priceSpecification: { '@type': 'UnitPriceSpecification', price: amount, priceCurrency: 'IDR', unitCode: item.month ? 'MON' : 'DAY' } } : {})
      }
    });
  }
  const similar = (parent?.items || []).filter(other => other.id !== item.id).slice(0, 8);
  const place = districtIn(item.district, lang);
  write(`listing/${item.id}.html`, render({
    url, lang, image: item.images[0],
    title: `${cut(`${item.title} ${place}`, 70)} | Bali Base`,
    description: cut(`${price ? `${price}. ` : ''}${item.text}`, 160),
    data,
    body: `${crumbs.html}
<h1>${esc(item.title)}</h1>
<p class="muted">${esc(place)}${day(item.date) ? ` · ${UI[lang].updated}: ${day(item.date)}` : ''}${item.eventDate ? ` · ${UI[lang].event}: ${esc(item.eventDate)}` : ''}</p>
${price ? `<p class="price">${price}</p>` : ''}
<a class="button" href="/?listing=${item.id}&amp;lang=${lang}">${UI[lang].contact}</a>
${item.images.length ? `<div class="photos">${item.images.map((image, index) => `<img src="${esc(image)}" alt="${esc(`${item.title} ${index + 1}`)}"${index ? ' loading="lazy"' : ''} />`).join('')}</div>` : ''}
<div class="text">${esc(item.text)}</div>
${similar.length ? `<h2>${UI[lang].similar}</h2><div class="grid">${similar.map(other => card(other, lang)).join('\n')}</div>` : ''}`
  }));
  sitemap.push({ url, date: day(item.date) });
}

write('404.html', render({
  url: '/404', lang: 'en', noindex: true, title: 'Page not found | Bali Base', description: 'This page does not exist.',
  body: `<h1>Page not found</h1><p>The listing may have been removed. / Страница не найдена: возможно, объявление уже снято.</p>
<p><a class="button" href="/en/">Bali listings</a> <a class="button" href="/ru/">Объявления Бали</a></p>`
}));
// /adm is a route of the app: the server answers 404 for a path without a file.
write('adm.html', readFileSync(path.join(DIST, 'index.html'), 'utf8')
  .replace(/<link rel="(canonical|alternate)"[^>]*>\s*/g, '')
  .replace('</title>', '</title>\n    <meta name="robots" content="noindex" />'));
write('robots.txt', `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`);
write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${sitemap.slice(0, 50_000).map(({ url, date, alternates }) => `<url><loc>${SITE}${url}</loc>${date ? `<lastmod>${date}</lastmod>` : ''}${Object.entries(alternates || {}).map(([lang, href]) => `<xhtml:link rel="alternate" hreflang="${lang}" href="${SITE}${href}"/>`).join('')}</url>`).join('\n')}
</urlset>
`);
if (items.length) write('seo-listings.json', JSON.stringify(items));
console.log(`[seo] ${items.length} listing pages, ${sections.size} sections, ${written.size} files`);
