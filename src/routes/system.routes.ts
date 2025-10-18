import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth';
import { cleanupStaleLocks } from '../jobs/cleanup-locks';

const router = Router();

// All routes require authentication
router.use(requireAuth);

// Manual cleanup endpoint (Admin only)
router.post('/cleanup-locks', requireRole('Admin'), async (req, res) => {
  try {
    const result = await cleanupStaleLocks();
    res.json({ 
      message: 'Cleanup completed', 
      locksCleared: result.cleaned,
    });
  } catch (error) {
    console.error('Error during manual cleanup:', error);
    res.status(500).json({ error: 'Cleanup failed' });
  }
});

// Health check endpoint
router.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

export default router;
