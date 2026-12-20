// One parser check on the owner's computer (Windows Task Scheduler, every 3 hours while it is on):
//   npm run telegram:import
// It works only when there is something to do: a source whose turn has come (by its frequency) or the Update
// button pressed on the site. Otherwise it exits at once, without touching the run status or the AI limits.
import '../env';
import { isDue } from './schedule';
import { runImport } from './pipeline';
import { claimRun, getChannelEntries, getChannelStates, getRun } from './store';

const current = await getRun();
// Started by the local admin button: the run is already claimed (step "queued").
const claimedByButton = Boolean(current?.running && current.step === 'queued');
// Update pressed on the live site: asked after the last run started.
const requested = Boolean(current?.requestedAt && (!current.startedAt || current.requestedAt > current.startedAt));

let manual = claimedByButton ? current?.mode !== 'scheduled' : requested;
if (!claimedByButton) {
  const [entries, states] = await Promise.all([getChannelEntries(), getChannelStates()]);
  const due = entries.filter(entry => isDue(entry, states[entry.name]));
  if (!requested && !due.length) {
    console.log('[Parser] nothing to do: no source is due and no update was requested.');
    process.exit(0);
  }
  if (!(await claimRun(manual ? 'manual' : 'scheduled'))) {
    console.log('[Parser] another run is in progress, exiting.');
    process.exit(0);
  }
  manual = requested;
}

try {
  await runImport({ onlyDue: !manual });
  process.exit(0);
} catch (error) {
  console.error('[Parser] failed:', error);
  process.exit(1);
}
