// Background parser agent on the owner's computer, started hidden at Windows logon:
//   npm run parser:watch   (scripts/parser-watcher.cmd)
// It marks the computer online in telegram_import/agent, starts the import as soon as Update is pressed on the
// site (from any device), and runs the sources whose turn has come: at start (missed while the computer was off)
// and then periodically. Each import runs in a child process (job.ts), one at a time.
// It also publishes the active listings as a few packed documents for the visitors (listingSnapshot.ts).
import '../env';
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import path from 'node:path';
import { adminDb } from '../firebaseAdmin';
import { startListingSnapshot } from './listingSnapshot';
import { isDue } from './schedule';
import { getChannelEntries, getChannelStates, isRequested, type ImportRun } from './store';
import { isRunAlive } from '../../utils/parserSources';

const ONLINE_MS = 60 * 1000;
const DUE_CHECK_MS = 30 * 60 * 1000;
const ROOT = process.cwd();
const LOG_FILE = path.join(ROOT, 'logs', 'telegram-import.log');
const TSX_CLI = path.join(ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const JOB = path.join(ROOT, 'src', 'server', 'telegramImport', 'job.ts');

mkdirSync(path.dirname(LOG_FILE), { recursive: true });
const logStream = createWriteStream(LOG_FILE, { flags: 'a' });
const log = (line: string) => logStream.write(`[Watcher ${new Date().toLocaleString()}] ${line}\n`);

const IMPORT = adminDb.collection('telegram_import');
let child: ReturnType<typeof spawn> | null = null;
let lastRun: ImportRun | null = null;

const markOnline = () => IMPORT.doc('agent').set({ onlineAt: new Date().toISOString() }, { merge: true })
  .catch(error => log(`online mark failed: ${error instanceof Error ? error.message : error}`));

const runJob = (reason: string) => {
  if (child) return;
  log(`starting import (${reason})`);
  logStream.write(`===== ${new Date().toLocaleString()} =====\n`);
  child = spawn(process.execPath, [TSX_CLI, JOB], { cwd: ROOT, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout?.pipe(logStream, { end: false });
  child.stderr?.pipe(logStream, { end: false });
  child.on('exit', code => {
    logStream.write(`exit code ${code}\n`);
    child = null;
    // Update may have been pressed again during the run.
    void checkWork('after run');
  });
};

const checkWork = async (reason: string) => {
  if (child) return;
  try {
    const run = lastRun || ((await IMPORT.doc('run').get()).data() as ImportRun | undefined) || null;
    if (isRunAlive(run)) return;
    if (isRequested(run)) return runJob('update pressed');
    const [entries, states] = await Promise.all([getChannelEntries(), getChannelStates()]);
    if (entries.some(entry => isDue(entry, states[entry.name]))) runJob(`${reason}: sources due`);
  } catch (error) {
    log(`check failed: ${error instanceof Error ? error.message : error}`);
  }
};

log('started');
void markOnline();
setInterval(() => void markOnline(), ONLINE_MS);
setInterval(() => void checkWork('scheduled check'), DUE_CHECK_MS);
startListingSnapshot(log);

// The Update button writes requestedAt into the run doc; the listener reacts within seconds. After a lost
// connection (sleep, network change) the listener is opened again; the minute check below covers the gap.
let first = true;
const listen = () => {
  IMPORT.doc('run').onSnapshot(snapshot => {
    lastRun = (snapshot.data() as ImportRun | undefined) || null;
    if (first) {
      first = false;
      void checkWork('computer started');
    } else if (isRequested(lastRun)) {
      void checkWork('update pressed');
    }
  }, error => {
    log(`listener error: ${error.message}, reconnecting in 30s`);
    lastRun = null;
    setTimeout(listen, 30 * 1000);
  });
};
listen();

// Fallback while the listener is down: an Update request is noticed within a minute.
setInterval(() => {
  if (child) return;
  void IMPORT.doc('run').get()
    .then(snapshot => {
      const run = (snapshot.data() as ImportRun | undefined) || null;
      if (isRequested(run) && !isRunAlive(run)) runJob('update pressed');
    })
    .catch(error => log(`request check failed: ${error instanceof Error ? error.message : error}`));
}, ONLINE_MS);

const shutdown = () => {
  void IMPORT.doc('agent').set({ onlineAt: null }, { merge: true }).finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('unhandledRejection', error => log(`unhandled: ${error instanceof Error ? error.message : error}`));
process.on('uncaughtException', error => log(`uncaught: ${error.message}`));
process.on('SIGTERM', shutdown);
