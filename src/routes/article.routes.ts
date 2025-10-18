import { Router } from 'express';
import {
  createArticle,
  getArticleById,
  listArticles,
  updateArticle,
  deleteArticle,
  acquireLock,
  releaseLock,
  restoreVersion,
} from '../controllers/article.controller';
import {
  submitToRC,
  startRCReview,
  sendBackToRedacteur,
  validateAndSendToCVC,
  startCVCReview,
  sendBackToRC,
  validateForBroadcast,
  broadcastArticle,
} from '../controllers/workflow.controller';
import { requireAuth, requireRole } from '../middleware/auth';

const router = Router();

// All routes require authentication
router.use(requireAuth);

// Article CRUD
router.post('/', requireRole('Redacteur', 'Redacteur-Chef', 'CVC', 'Admin'), createArticle);
router.get('/', listArticles);
router.get('/:id', getArticleById);
router.put('/:id', requireRole('Redacteur', 'Redacteur-Chef', 'CVC', 'Admin'), updateArticle);
router.delete('/:id', requireRole('Redacteur', 'Redacteur-Chef', 'CVC', 'Admin'), deleteArticle);

// Edit Locking
router.post('/:id/lock', acquireLock);
router.post('/:id/unlock', releaseLock);

// Version Management
router.post('/:id/restore/:versionId', requireRole('CVC', 'Admin'), restoreVersion);

// Workflow: Submit
router.post('/:id/submit', requireRole('Redacteur'), submitToRC);

// Workflow: Redacteur-Chef
router.post('/:id/review/rc/start', requireRole('Redacteur-Chef'), startRCReview);
router.post('/:id/review/rc/send-back', requireRole('Redacteur-Chef', 'CVC'), sendBackToRedacteur);
router.post('/:id/review/rc/validate', requireRole('Redacteur-Chef'), validateAndSendToCVC);

// Workflow: CVC
router.post('/:id/review/cvc/start', requireRole('CVC'), startCVCReview);
router.post('/:id/review/cvc/send-back', requireRole('CVC'), sendBackToRC);
router.post('/:id/review/cvc/validate', requireRole('CVC'), validateForBroadcast);
router.post('/:id/broadcast', requireRole('CVC'), broadcastArticle);

export default router;
