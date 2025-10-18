import cron from 'node-cron';
import prisma from '../config/database';

/**
 * Cleanup job to remove stale edit locks
 * Runs every 5 minutes
 */
export const startCleanupLocksJob = () => {
  // Run every 5 minutes
  cron.schedule('*/5 * * * *', async () => {
    try {
      console.log('[Cleanup Job] Starting stale lock cleanup...');

      const now = new Date();

      // Find expired locks
      const expiredLocks = await prisma.aps2024_edit_locks.findMany({
        where: {
          locked_until: {
            lt: now,
          },
        },
        select: {
          id_article: true,
          lock_token: true,
          locked_by: true,
        },
      });

      if (expiredLocks.length === 0) {
        console.log('[Cleanup Job] No stale locks found');
        return;
      }

      console.log(`[Cleanup Job] Found ${expiredLocks.length} stale locks`);

      // Remove expired locks in a transaction
      await prisma.$transaction(async (tx) => {
        // Clear article locks
        await tx.aps2024_articles.updateMany({
          where: {
            id_article: {
              in: expiredLocks.map(l => l.id_article),
            },
            edit_lock_until: {
              lt: now,
            },
          },
          data: {
            edit_lock_token: null,
            edit_lock_until: null,
          },
        });

        // Delete lock records
        await tx.aps2024_edit_locks.deleteMany({
          where: {
            locked_until: {
              lt: now,
            },
          },
        });
      });

      console.log(`[Cleanup Job] Successfully cleaned up ${expiredLocks.length} stale locks`);

      // Log the cleanup action
      await prisma.aps2024_audit_logs.create({
        data: {
          user_id: null,
          action: 'CLEANUP_STALE_LOCKS',
          object_type: 'system',
          details: JSON.stringify({
            count: expiredLocks.length,
            articles: expiredLocks.map(l => l.id_article),
          }),
          ip_address: 'system',
        },
      });
    } catch (error) {
      console.error('[Cleanup Job] Error cleaning up stale locks:', error);
      
      // Log the error
      try {
        await prisma.aps2024_audit_logs.create({
          data: {
            user_id: null,
            action: 'CLEANUP_STALE_LOCKS_ERROR',
            object_type: 'system',
            details: JSON.stringify({ error: String(error) }),
            ip_address: 'system',
          },
        });
      } catch (logError) {
        console.error('[Cleanup Job] Failed to log error:', logError);
      }
    }
  });

  console.log('[Cleanup Job] Scheduled to run every 5 minutes');
};

/**
 * Manual cleanup function (can be called via API endpoint)
 */
export const cleanupStaleLocks = async () => {
  const now = new Date();

  const result = await prisma.$transaction(async (tx) => {
    // Get count of stale locks
    const count = await tx.aps2024_edit_locks.count({
      where: {
        locked_until: {
          lt: now,
        },
      },
    });

    if (count === 0) {
      return { cleaned: 0 };
    }

    // Clear article locks
    await tx.aps2024_articles.updateMany({
      where: {
        edit_lock_until: {
          lt: now,
        },
      },
      data: {
        edit_lock_token: null,
        edit_lock_until: null,
      },
    });

    // Delete lock records
    await tx.aps2024_edit_locks.deleteMany({
      where: {
        locked_until: {
          lt: now,
        },
      },
    });

    return { cleaned: count };
  });

  return result;
};
