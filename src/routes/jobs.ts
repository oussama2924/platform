import { Router } from 'express';
import { prisma } from '../services/prisma.js';
import ms from 'ms';
import { requireAuth, requireRoles } from '../middleware/auth.js';

export const router = Router();

// Cleanup stale edit locks older than now (or threshold)
router.post('/cleanup-stale-locks', requireAuth, requireRoles('Admin'), async (req, res) => {
  const thresholdMs = req.body?.thresholdMs ? Number(req.body.thresholdMs) : ms('1m');
  const now = new Date();
  const deleted = await prisma.aps2024_articles.updateMany({
    where: { edit_lock_until: { lt: now } },
    data: { edit_lock_token: null, edit_lock_until: null },
  });
  res.json({ cleared: deleted.count, thresholdMs });
});
