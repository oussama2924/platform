import { Router } from 'express';
import { prisma } from '../services/prisma.js';
import { ArticleState } from '@prisma/client';
import { requireAuth } from '../middleware/auth.js';

export const router = Router();

function ensureTopicScope(role: string, userTopicId: number | null | undefined, articleTopicId: number) {
  if ((role === 'Redacteur' || role === 'Redacteur-Chef') && userTopicId !== articleTopicId) {
    const err: any = new Error('Forbidden');
    err.status = 403;
    throw err;
  }
}

router.post('/:id/submit', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = req.session.user!;
  const article = await prisma.aps2024_articles.findUnique({ where: { id_article: id } });
  if (!article) return res.status(404).json({ error: 'Not found' });
  ensureTopicScope(user.role, user.topicId ?? null, article.id_topic);
  if (user.role !== 'Redacteur' && user.role !== 'Redacteur-Chef') return res.status(403).json({ error: 'Forbidden' });
  if (article.state !== ArticleState.DRAFT && article.state !== ArticleState.SENT_BACK_TO_REDACTEUR) return res.status(400).json({ error: 'Invalid state' });

  const updated = await prisma.$transaction(async (tx) => {
    const updatedArticle = await tx.aps2024_articles.update({
      where: { id_article: id },
      data: { state: ArticleState.SUBMITTED_TO_RC },
    });
    await tx.aps2024_article_flow_logs.create({
      data: {
        id_article: id,
        from_state: article.state,
        to_state: ArticleState.SUBMITTED_TO_RC,
        performed_by: user.id,
        comment: req.body?.comment ?? 'Submitted to RC',
      },
    });
    return updatedArticle;
  });
  res.json(updated);
});

router.post('/:id/review-rc', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = req.session.user!;
  if (user.role !== 'Redacteur-Chef' && user.role !== 'CVC' && user.role !== 'Admin') return res.status(403).json({ error: 'Forbidden' });
  const { action, comment } = req.body as { action: 'send_back' | 'validate' | 'correct'; comment?: string };

  const article = await prisma.aps2024_articles.findUnique({ where: { id_article: id } });
  if (!article) return res.status(404).json({ error: 'Not found' });
  ensureTopicScope(user.role, user.topicId ?? null, article.id_topic);
  if (article.state !== ArticleState.SUBMITTED_TO_RC && article.state !== ArticleState.RC_REVIEW) return res.status(400).json({ error: 'Invalid state' });

  const result = await prisma.$transaction(async (tx) => {
    let toState = article.state;
    let relatedVersion: bigint | null = null;
    if (action === 'correct') {
      toState = ArticleState.RC_REVIEW;
    } else if (action === 'send_back') {
      toState = ArticleState.SENT_BACK_TO_REDACTEUR;
    } else if (action === 'validate') {
      toState = ArticleState.SUBMITTED_TO_CVC;
    }

    const updatedArticle = await tx.aps2024_articles.update({
      where: { id_article: id },
      data: { state: toState },
    });

    const log = await tx.aps2024_article_flow_logs.create({
      data: {
        id_article: id,
        from_state: article.state,
        to_state: toState,
        performed_by: user.id,
        comment: comment ?? action,
        related_version: relatedVersion ?? undefined,
      },
    });

    return { updatedArticle, log };
  });

  res.json(result.updatedArticle);
});

router.post('/:id/review-cvc', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = req.session.user!;
  if (user.role !== 'CVC' && user.role !== 'Admin') return res.status(403).json({ error: 'Forbidden' });
  const { action, comment } = req.body as { action: 'send_back' | 'validate' | 'correct'; comment?: string };

  const article = await prisma.aps2024_articles.findUnique({ where: { id_article: id } });
  if (!article) return res.status(404).json({ error: 'Not found' });
  if (article.state !== ArticleState.SUBMITTED_TO_CVC && article.state !== ArticleState.CVC_REVIEW) return res.status(400).json({ error: 'Invalid state' });

  const result = await prisma.$transaction(async (tx) => {
    let toState = article.state;
    let relatedVersion: bigint | null = null;
    if (action === 'correct') {
      toState = ArticleState.CVC_REVIEW;
    } else if (action === 'send_back') {
      toState = ArticleState.SUBMITTED_TO_RC;
    } else if (action === 'validate') {
      toState = ArticleState.READY_TO_BROADCAST;
    }

    const updatedArticle = await tx.aps2024_articles.update({
      where: { id_article: id },
      data: { state: toState },
    });

    const log = await tx.aps2024_article_flow_logs.create({
      data: {
        id_article: id,
        from_state: article.state,
        to_state: toState,
        performed_by: user.id,
        comment: comment ?? action,
        related_version: relatedVersion ?? undefined,
      },
    });

    return { updatedArticle, log };
  });

  res.json(result.updatedArticle);
});

router.post('/:id/broadcast', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = req.session.user!;
  if (user.role !== 'CVC' && user.role !== 'Admin') return res.status(403).json({ error: 'Forbidden' });
  const { medium } = req.body as { medium?: string };

  const article = await prisma.aps2024_articles.findUnique({ where: { id_article: id } });
  if (!article) return res.status(404).json({ error: 'Not found' });
  if (article.state !== ArticleState.READY_TO_BROADCAST && article.state !== ArticleState.BROADCASTED) return res.status(400).json({ error: 'Invalid state' });

  const result = await prisma.$transaction(async (tx) => {
    const today = new Date();
    const dateOnly = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));

    const upsert = await tx.aps2024_daily_label_counter.upsert({
      where: { date: dateOnly },
      update: { counter: { increment: 1 } },
      create: { date: dateOnly, counter: 1 },
    });

    const counterValue = upsert.counter;
    const y = dateOnly.getUTCFullYear();
    const m = String(dateOnly.getUTCMonth() + 1).padStart(2, '0');
    const d = String(dateOnly.getUTCDate()).padStart(2, '0');
    const label = `${y}${m}${d}-${String(counterValue).padStart(3, '0')}`;

    const updatedArticle = await tx.aps2024_articles.update({
      where: { id_article: id },
      data: { state: ArticleState.BROADCASTED, is_broadcasted: true, label, published_at: new Date() },
    });

    await tx.aps2024_broadcasts.create({
      data: {
        id_article: id,
        label,
        broadcasted_by: user.id,
        medium,
      },
    });

    await tx.aps2024_article_flow_logs.create({
      data: {
        id_article: id,
        from_state: article.state,
        to_state: ArticleState.BROADCASTED,
        performed_by: user.id,
        comment: `Broadcast ${medium ?? ''}`.trim(),
      },
    });

    return updatedArticle;
  });

  res.json(result);
});
