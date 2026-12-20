// Entry point of the Cloud Run job (and of the scheduled import): one parser run.
// Started by Cloud Scheduler it updates only the sources whose turn has come; started by the admin button, all checked ones.
//   npm run telegram:import
import '../env';
import { runImport } from './pipeline';
import { claimRun, getRun } from './store';

// A run started from the admin button is already claimed (step "queued"); a scheduled run claims it here.
const current = await getRun();
const claimedByButton = current?.running && current.step === 'queued';
if (!claimedByButton && !(await claimRun())) {
  console.log('[Parser] another run is in progress, exiting.');
  process.exit(0);
}

try {
  await runImport({ onlyDue: !claimedByButton || current?.mode === 'scheduled' });
  process.exit(0);
} catch (error) {
  console.error('[Parser] failed:', error);
  process.exit(1);
}
