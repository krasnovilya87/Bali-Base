// A local copy of telegram_posts, so a parser run does not read the whole buffer (many thousands of documents)
// from Firestore every time: the free plan allows 50,000 reads a day for the site and the parser together.
// The file is a journal: the first line is { id, fullAt }, every next line is one written document part
// { key, post?, pass1?, pass2?, uploaded? } or { key, deleted: true }. Firestore stays the source of truth:
//   - the number of posts of a source is compared with Firestore, a source that differs is read again;
//   - the whole copy is read again when another computer ran the parser after this one, and every FULL_DAYS.
import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { StoredPost } from './store';

const FULL_DAYS = 30;

type Meta = { id: string; fullAt: string };
type Line = Partial<StoredPost> & { key: string; deleted?: boolean };
export type PostSource = {
  loadAll: () => Promise<StoredPost[]>;
  loadChannel: (channel: string) => Promise<StoredPost[]>;
  countChannel: (channel: string) => Promise<number>;
  // Id of the copy that ran last; written by claim().
  lastUser: () => Promise<string>;
  claim: (id: string) => Promise<unknown>;
};

export const createPostCache = (file: string, source: PostSource) => {
  let meta: Meta | null = null;
  let posts = new Map<string, StoredPost>();
  let size = -1; // size of the file this process knows: another process may have added lines

  const fileSize = () => (existsSync(file) ? statSync(file).size : 0);

  const forget = () => {
    meta = null;
    posts = new Map();
    size = -1;
    try {
      rmSync(file, { force: true });
    } catch (error) {
      console.warn('[Parser] local copy of the posts not removed:', error);
    }
  };

  const applyLine = ({ key, deleted, ...part }: Line) => {
    if (deleted) posts.delete(key);
    else posts.set(key, { ...posts.get(key), ...part } as StoredPost);
  };

  const readFile = () => {
    meta = null;
    posts = new Map();
    size = fileSize();
    if (!size) return;
    const [head, ...lines] = readFileSync(file, 'utf8').split('\n').filter(Boolean);
    lines.forEach(line => applyLine(JSON.parse(line)));
    meta = JSON.parse(head);
  };

  const writeFile = () => {
    try {
      mkdirSync(path.dirname(file), { recursive: true });
      const lines = [...posts].map(([key, item]) => JSON.stringify({ ...item, key }));
      writeFileSync(`${file}.tmp`, `${[JSON.stringify(meta), ...lines].join('\n')}\n`);
      renameSync(`${file}.tmp`, file);
      size = fileSize();
    } catch (error) {
      // Without the file the parser works as before, reading Firestore.
      console.warn('[Parser] local copy of the posts not saved:', error);
      size = -1;
    }
  };

  const open = () => {
    if (meta && fileSize() === size) return;
    try {
      readFile();
    } catch (error) {
      console.warn('[Parser] local copy of the posts is damaged, reading Firestore:', error);
      forget();
    }
  };

  const replace = (items: StoredPost[]) => items.forEach(item => posts.set(item.post.key, item));

  // Makes the copy usable for these sources.
  const sync = async (channels: string[]) => {
    open();
    const current = meta as Meta | null;
    const fresh = current && Date.now() - Date.parse(current.fullAt) < FULL_DAYS * 86_400_000;
    if (!current || !fresh || await source.lastUser() !== current.id) {
      const all = await source.loadAll();
      posts = new Map();
      replace(all);
      meta = { id: current?.id || randomUUID(), fullAt: new Date().toISOString() };
      writeFile();
      await source.claim(meta.id);
      return;
    }
    const counts = new Map<string, number>();
    posts.forEach(item => counts.set(item.post?.channel, (counts.get(item.post?.channel) || 0) + 1));
    let changed = false;
    for (const channel of channels) {
      if (await source.countChannel(channel) === (counts.get(channel) || 0)) continue;
      const items = await source.loadChannel(channel);
      [...posts].forEach(([key, item]) => { if (item.post?.channel === channel) posts.delete(key); });
      replace(items);
      changed = true;
    }
    if (changed) writeFile();
  };

  return {
    /** Every stored post of these sources. */
    load: async (channels: string[]) => {
      await sync(channels);
      const wanted = new Set(channels);
      return [...posts.values()].filter(item => item.post?.key && wanted.has(item.post.channel));
    },
    /** Called after the same change is written to Firestore. */
    write: (lines: Line[]) => {
      if (!lines.length || !fileSize()) return; // no copy on this computer yet
      try {
        const known = meta && fileSize() === size;
        appendFileSync(file, `${lines.map(line => JSON.stringify(line)).join('\n')}\n`);
        if (!known) return; // the file is read again by the next load
        lines.map(line => JSON.parse(JSON.stringify(line)) as Line).forEach(applyLine);
        size = fileSize();
      } catch (error) {
        console.warn('[Parser] local copy of the posts not updated:', error);
        forget();
      }
    }
  };
};
