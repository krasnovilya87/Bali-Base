// Titles of imported listings saved before the parser had one title format (src/server/telegramImport/titles.ts).
// Step 1 writes the list of changes to logs/unify-titles-plan.json and prints it; nothing changes on the site:
//   npx tsx scripts/unify-listing-titles.ts [--ai]
// Lines that should not change can be deleted from the plan. Step 2 applies exactly that plan:
//   npx tsx scripts/unify-listing-titles.ts --apply
// To undo it: npx tsx scripts/unify-listing-titles.ts --undo
// --ai asks the AI for services, events, community posts and goods without a brand and model (uses the parser's
// free daily limits); its answers are kept in logs/unify-titles-answers.json, so a stopped run continues.
// A title edited by hand is left alone.
import '../src/server/env';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { MOTORCYCLE_OTHER_MODEL_PREFIX } from '../src/config/motorcycleCatalog';
import { adminDb } from '../src/server/firebaseAdmin';
import { AiQuotaExhausted, askModel } from '../src/server/telegramImport/ai';
import type { Listing, Pass2 } from '../src/server/telegramImport/extract';
import { getSiteSchema } from '../src/server/telegramImport/schema';
import type { StoredPost } from '../src/server/telegramImport/store';
import { ITEM_TITLE_KEYS, TITLE_RULES, needsTitleAnswer, unifiedTitle } from '../src/server/telegramImport/titles';

const COLLECTIONS = ['market', 'services', 'housing_for_rent_listing', 'transport_for_rent'];
const HIDDEN = new Set(['rejected', 'declined', 'banned']);
const PLAN_FILE = 'logs/unify-titles-plan.json';
const ANSWERS_FILE = 'logs/unify-titles-answers.json';
const AI_BATCH = 12;
const WRITE_BATCH = 400;
const READ_BATCH = 300;
const TITLE_KEYS = ['itemType', 'itemSize', 'itemProcessor', 'modelYear', 'cardTitle'];

type Change = { path: string; from: string; to: string };
type Item = { path: string; listing: Listing; details: Pass2 };
type Answers = Record<string, Pass2>;

const readJson = <T>(file: string, fallback: T): T => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
const writeJson = (file: string, value: unknown) => {
  mkdirSync('logs', { recursive: true });
  writeFileSync(file, JSON.stringify(value, null, 2));
};
const same = (a: unknown, b: unknown) => String(a || '').trim() === String(b || '').trim();

// "Yamaha NMAX 2023" from the fields of a rented vehicle, or '' when the model is not known.
const vehicleTitle = (listing: Listing, details: Pass2) => {
  const value = String(listing.vehicleModel || '');
  const known = (getSiteSchema().transport.models[listing.subCategory] || []).find(model => model.value === value);
  const model = known?.label || (value.startsWith(MOTORCYCLE_OTHER_MODEL_PREFIX)
    ? value.slice(MOTORCYCLE_OTHER_MODEL_PREFIX.length)
    : String(details.vehicleModelName || '').trim());
  if (!model) return '';
  const brand = String(known?.brand || listing.vehicleBrand || '');
  const year = /^\d{4}$/.test(String(listing.yearBuilt || '')) ? String(listing.yearBuilt) : '';
  return [brand && !model.toLowerCase().startsWith(brand.toLowerCase()) ? brand : '', model, year].filter(Boolean).join(' ');
};

// The titles the parser itself could have given; any other title was written by a person.
const isParserTitle = (listing: Listing, stored: StoredPost | undefined) => {
  if (!stored?.pass1) return true; // the post is gone, there is nothing to compare with
  const attributes = listing.classifiedAttributes || {};
  const brand = String(attributes.classified_brand || '');
  const model = String(attributes.classified_model || '');
  return [
    stored.pass1.title,
    stored.post.text.slice(0, 60),
    String(stored.pass2?.itemTitle || '').trim().slice(0, 80),
    String(stored.pass2?.propertyName || '').trim().slice(0, 80),
    model,
    `${brand} ${model}`
  ].some(title => same(title, listing.title));
};

const askTitles = async (items: Item[], answers: Answers) => {
  const groups = new Map<string, Item[]>();
  items.forEach(item => groups.set(item.listing.category, [...(groups.get(item.listing.category) || []), item]));
  let done = 0;
  for (const [section, group] of groups) {
    const rules = section === 'ads' ? ITEM_TITLE_KEYS : TITLE_RULES[section];
    for (let start = 0; start < group.length; start += AI_BATCH) {
      const chunk = group.slice(start, start + AI_BATCH);
      const posts = chunk.map(({ listing }, index) =>
        `### POST ${index} (${listing.subCategory})\n${listing.title}\n${String(listing.description || '').slice(0, 1000)}`).join('\n\n');
      const answer = await askModel(
        `Give the parts of a short listing title for every post. Use only facts written in the post.\nKeys:\n${rules}\n`
        + `Return a JSON array, one object per post: [{"i": <post index>, <keys>...}].\n\nPOSTS:\n${posts}`,
        line => console.log(line),
        async () => undefined
      );
      for (const row of Array.isArray(answer) ? answer : []) {
        const item = chunk[Number(row?.i)];
        if (item) answers[item.path] = Object.fromEntries(TITLE_KEYS.filter(key => row[key]).map(key => [key, row[key]]));
      }
      writeJson(ANSWERS_FILE, answers);
      done += chunk.length;
      console.log(`AI titles: ${done}/${items.length}`);
    }
  }
};

// The stored posts of these listings only: the whole buffer is several times larger and every read counts
// towards the daily Firestore quota.
const loadStoredPosts = async (keys: string[]) => {
  const posts = new Map<string, StoredPost>();
  for (let start = 0; start < keys.length; start += READ_BATCH) {
    const references = keys.slice(start, start + READ_BATCH).map(key => adminDb.collection('telegram_posts').doc(key));
    (await adminDb.getAll(...references)).forEach(doc => {
      const stored = doc.data() as StoredPost | undefined;
      if (stored?.post?.key) posts.set(doc.id, stored);
    });
  }
  return posts;
};
const postKey = (listingId: string) => listingId.replace(/^(tg|site)-/, '');

const makePlan = async (useAi: boolean) => {
  const answers = readJson<Answers>(ANSWERS_FILE, {});
  const items: Item[] = [];
  let edited = 0;
  const found: Array<{ id: string; path: string; listing: Listing }> = [];
  for (const collection of COLLECTIONS) {
    const snapshot = await adminDb.collection(collection).where('importSource', 'in', ['telegram', 'site']).get();
    for (const doc of snapshot.docs) {
      const listing = doc.data() as Listing;
      if (HIDDEN.has(listing.status) || !listing.category || !listing.title || listing.sourceTitle) continue;
      found.push({ id: doc.id, path: doc.ref.path, listing });
    }
  }
  const posts = await loadStoredPosts(found.map(({ id }) => postKey(id)));
  for (const { id, path, listing } of found) {
    const stored = posts.get(postKey(id));
    const details = { ...(stored?.pass2 || {}), ...(answers[path] || {}) };
    // The title of a rented vehicle is built from its fields, so an edited one cannot be told from the saved answers.
    if (listing.category !== 'transport' && !isParserTitle(listing, stored)) {
      edited += 1;
      continue;
    }
    items.push({ path, listing, details });
  }

  const waiting = items.filter(({ path, listing, details }) => !answers[path] && needsTitleAnswer(listing, details));
  if (useAi && waiting.length) {
    try {
      await askTitles(waiting, answers);
    } catch (error) {
      if (!(error instanceof AiQuotaExhausted)) throw error;
      console.log('AI daily limit reached: run the same command again later, it continues from here.');
    }
  }

  const plan: Change[] = [];
  for (const { path, listing, details } of items) {
    const to = listing.category === 'transport'
      ? vehicleTitle(listing, details)
      : unifiedTitle(listing, { ...details, ...(answers[path] || {}) });
    if (to && !same(to, listing.title)) plan.push({ path, from: listing.title, to });
  }
  writeJson(PLAN_FILE, plan);
  plan.forEach(({ path, from, to }) => console.log(`${path}\n  - ${from.replace(/\s+/g, ' ')}\n  + ${to}`));
  const left = waiting.filter(({ path }) => !answers[path]).length;
  console.log(`\ntitles to change: ${plan.length}, edited by hand (left alone): ${edited}, `
    + `without an AI answer: ${left}${left && !useAi ? ' (add --ai)' : ''}\nplan: ${PLAN_FILE}\nnothing changed on the site; to write the plan add --apply`);
};

// Writes the plan, or takes it back. A listing whose title has changed since is skipped.
const writePlan = async (undo: boolean) => {
  if (!existsSync(PLAN_FILE)) throw new Error(`${PLAN_FILE} not found: run the script without --apply first.`);
  const plan = readJson<Change[]>(PLAN_FILE, []);
  let written = 0;
  for (let start = 0; start < plan.length; start += WRITE_BATCH) {
    const chunk = plan.slice(start, start + WRITE_BATCH);
    const documents = await adminDb.getAll(...chunk.map(({ path }) => adminDb.doc(path)));
    const batch = adminDb.batch();
    chunk.forEach(({ from, to }, index) => {
      const document = documents[index];
      if (!document.exists || !same(document.get('title'), undo ? to : from)) return;
      // The duplicate check keeps comparing the title of the post (duplicates.ts).
      batch.update(document.ref, undo ? { title: from, sourceTitle: '' } : { title: to, sourceTitle: from });
      written += 1;
    });
    await batch.commit();
  }
  if (!undo) writeJson(`logs/unify-titles-applied-${new Date().toISOString().replace(/[:.]/g, '-')}.json`, plan);
  console.log(`${undo ? 'restored' : 'changed'}: ${written} of ${plan.length}`);
};

const args = process.argv.slice(2);
const run = args.includes('--undo') ? writePlan(true) : args.includes('--apply') ? writePlan(false) : makePlan(args.includes('--ai'));
run.then(() => process.exit(0)).catch(error => {
  console.error(error);
  process.exit(1);
});
