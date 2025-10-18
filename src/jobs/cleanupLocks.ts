import { prisma } from '../services/prisma.js';
import cron from 'node-cron';

export function scheduleCleanupStaleLocks() {
  // Every minute
  cron.schedule('* * * * *', async () => {
    try {
      const now = new Date();
      const result = await prisma.aps2024_articles.updateMany({
        where: { edit_lock_until: { lt: now } },
        data: { edit_lock_token: null, edit_lock_until: null },
      });
      if (result.count > 0) {
        // eslint-disable-next-line no-console
        console.log(`[cron] Cleared ${result.count} stale edit locks`);
      }
      // Optional: clear external locks table if used
      await prisma.aps2024_edit_locks.deleteMany({ where: { locked_until: { lt: now } } }).catch(() => {});
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[cron] cleanup error', err);
    }
  });
}
