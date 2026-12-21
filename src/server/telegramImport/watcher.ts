// Background parser agent on the owner's computer, started hidden at Windows logon:
//   npm run parser:watch   (scripts/parser-watcher.cmd)
// It marks the computer online in telegram_import/agent, starts the import as soon as Update is pressed on the
// site (from any device), and runs the sources whose turn has come: at start (missed while the computer was off)
// and then periodically. Each import runs in a child process (job.ts), one at a time.
import '../env';
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync } from 'node:fs';
import path from 'node:path';
import { adminDb } from '../firebaseAdmin';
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

// The Update button writes requestedAt into the run doc; the listener reacts within seconds.
let first = true;
IMPORT.doc('run').onSnapshot(snapshot => {
  lastRun = (snapshot.data() as ImportRun | undefined) || null;
  if (first) {
    first = false;
    void checkWork('computer started');
  } else if (isRequested(lastRun)) {
    void checkWork('update pressed');
  }
}, error => {
  // Windows Task Scheduler restarts the watcher after a failure.
  log(`listener error: ${error.message}`);
  process.exit(1);
});

const shutdown = () => {
  void IMPORT.doc('agent').set({ onlineAt: null }, { merge: true }).finally(() => process.exit(0));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
