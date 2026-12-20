import express, { type Response, type Router } from 'express';
import { rateLimit, requireAdmin, requireAuth } from '../security';
import { addChannel, getStatus, removeChannel, SourceInputError, startImport, stopImport, updateChannel } from './service';

// Input mistakes answer 400; anything else (Firestore down, missing credentials) answers 500 with the reason,
// so the admin tab shows the real cause instead of a generic failure.
const sendError = (res: Response, error: any) => {
  if (!(error instanceof SourceInputError)) console.error('[Parser] request failed:', error);
  res.status(error instanceof SourceInputError ? 400 : 500).json({ ok: false, error: error?.message || 'Parser request failed.' });
};

export const createTelegramImportRouter = (): Router => {
  const router = express.Router();
  router.use(requireAuth, requireAdmin);
  const writeLimit = rateLimit({ scope: 'admin-telegram-import', windowMs: 10 * 60 * 1000, max: 60 });

  router.get('/', async (_req, res) => {
    try {
      res.json({ ok: true, ...(await getStatus()) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/channels', writeLimit, async (req, res) => {
    try {
      const body = req.body || {};
      const channels = await addChannel(typeof body.channel === 'string' ? body.channel : '', body.days, body.everyDays, body.type);
      res.json({ ok: true, channels });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.delete('/channels/:channel', writeLimit, async (req, res) => {
    try {
      res.json({ ok: true, channels: await removeChannel(req.params.channel) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.patch('/channels/:channel', writeLimit, async (req, res) => {
    try {
      res.json({ ok: true, channels: await updateChannel(req.params.channel, { enabled: req.body?.enabled, everyDays: req.body?.everyDays }) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/stop', writeLimit, async (_req, res) => {
    try {
      await stopImport();
      res.json({ ok: true });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/run', writeLimit, async (_req, res) => {
    try {
      const started = await startImport('manual');
      res.status(started ? 202 : 409).json(started ? { ok: true } : { ok: false, error: 'Import is already running.' });
    } catch (error: any) {
      res.status(400).json({ ok: false, error: error.message });
    }
  });

  return router;
};
