import { Router } from 'express';
import { prisma } from '../services/prisma.js';
import { ArticleState } from '@prisma/client';
import { requireAuth } from '../middleware/auth.js';
import slugify from 'slugify';
import { randomUUID } from 'crypto';

export const router = Router();

// Create article (DRAFT) and version 1
router.post('/', requireAuth, async (req, res) => {
  const user = req.session.user!;
  const { title, content, summary, topicId, categories } = req.body as {
    title: string; content: string; summary?: string; topicId?: number; categories?: number[];
  };

  if (user.role === 'Redacteur' || user.role === 'Redacteur-Chef') {
    if (!user.topicId) return res.status(400).json({ error: 'User has no assigned topic' });
    if (topicId && topicId !== user.topicId) return res.status(403).json({ error: 'Topic mismatch' });
  }

  const finalTopicId = user.role === 'CVC' || user.role === 'Admin' ? (topicId ?? user.topicId ?? null) : user.topicId;
  if (!finalTopicId) return res.status(400).json({ error: 'topicId required' });

  const slug = slugify(title, { lower: true, strict: true, trim: true });

  const created = await prisma.$transaction(async (tx) => {
    const article = await tx.aps2024_articles.create({
      data: {
        title,
        slug,
        content,
        summary,
        id_topic: finalTopicId!,
        created_by_id: user.id,
      },
    });

    const version = await tx.aps2024_article_versions.create({
      data: {
        id_article: article.id_article,
        version_number: 1,
        title,
        slug,
        content,
        summary,
        changed_by_id: user.id,
        change_note: 'Initial draft',
      },
    });

    await tx.aps2024_article_flow_logs.create({
      data: {
        id_article: article.id_article,
        from_state: ArticleState.DRAFT,
        to_state: ArticleState.DRAFT,
        performed_by: user.id,
        comment: 'Article created',
        related_version: version.id_version,
      },
    });

    if (categories?.length) {
      await tx.aps2024_article_categories.createMany({
        data: categories.map((c) => ({ id_article: article.id_article, id_category: c })),
        skipDuplicates: true,
      });
    }

    return { article, version };
  });

  res.status(201).json(created.article);
});

// Read (by id)
router.get('/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = req.session.user!;
  const article = await prisma.aps2024_articles.findUnique({
    where: { id_article: id },
    include: { categories: true },
  });
  if (!article) return res.status(404).json({ error: 'Not found' });
  if ((user.role === 'Redacteur' || user.role === 'Redacteur-Chef') && user.topicId !== article.id_topic) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  res.json(article);
});

// Update draft content (creates new version)
router.put('/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = req.session.user!;
  const { title, content, summary, categories, lockToken } = req.body as {
    title?: string; content?: string; summary?: string; categories?: number[]; lockToken?: string;
  };
  const article = await prisma.aps2024_articles.findUnique({ where: { id_article: id } });
  if (!article) return res.status(404).json({ error: 'Not found' });
  if ((user.role === 'Redacteur' || user.role === 'Redacteur-Chef') && user.topicId !== article.id_topic) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  // Optimistic edit lock check
  if (article.edit_lock_token && article.edit_lock_until && article.edit_lock_until > new Date()) {
    if (!lockToken || lockToken !== article.edit_lock_token) {
      return res.status(409).json({ error: 'Article locked' });
    }
  }
  const newTitle = title ?? article.title;
  const newSlug = title ? slugify(title, { lower: true, strict: true, trim: true }) : article.slug;
  const newContent = content ?? article.content;
  const newSummary = summary ?? article.summary ?? undefined;

  const updated = await prisma.$transaction(async (tx) => {
    const latestVersion = await tx.aps2024_article_versions.findFirst({
      where: { id_article: id },
      orderBy: { version_number: 'desc' },
      select: { version_number: true },
    });
    const nextVersion = (latestVersion?.version_number ?? 0) + 1;

    const updatedArticle = await tx.aps2024_articles.update({
      where: { id_article: id },
      data: { title: newTitle, slug: newSlug, content: newContent, summary: newSummary },
    });

    const version = await tx.aps2024_article_versions.create({
      data: {
        id_article: id,
        version_number: nextVersion,
        title: newTitle,
        slug: newSlug,
        content: newContent,
        summary: newSummary,
        changed_by_id: user.id,
        change_note: 'Content update',
      },
    });

    await tx.aps2024_article_flow_logs.create({
      data: {
        id_article: id,
        from_state: article.state,
        to_state: article.state,
        performed_by: user.id,
        comment: 'Edited content',
        related_version: version.id_version,
      },
    });

    if (Array.isArray(categories)) {
      await tx.aps2024_article_categories.deleteMany({ where: { id_article: id } });
      if (categories.length) {
        await tx.aps2024_article_categories.createMany({
          data: categories.map((c) => ({ id_article: id, id_category: c })),
        });
      }
    }

    return updatedArticle;
  });

  res.json(updated);
});

// Delete (only if not broadcasted)
router.delete('/:id', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = req.session.user!;
  const article = await prisma.aps2024_articles.findUnique({ where: { id_article: id } });
  if (!article) return res.status(404).json({ error: 'Not found' });
  if (article.is_broadcasted) return res.status(400).json({ error: 'Cannot delete broadcasted article' });
  if ((user.role === 'Redacteur' || user.role === 'Redacteur-Chef') && user.topicId !== article.id_topic) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  await prisma.aps2024_articles.delete({ where: { id_article: id } });
  res.status(204).send();
});

// Acquire edit lock
router.post('/:id/lock', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const user = req.session.user!;
  const ttlMs = Number(req.body.ttlMs ?? 5 * 60 * 1000);
  const token = randomUUID();
  const until = new Date(Date.now() + Math.min(Math.max(ttlMs, 60_000), 30 * 60_000));

  const article = await prisma.aps2024_articles.findUnique({ where: { id_article: id } });
  if (!article) return res.status(404).json({ error: 'Not found' });
  if ((user.role === 'Redacteur' || user.role === 'Redacteur-Chef') && user.topicId !== article.id_topic) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  if (article.edit_lock_token && article.edit_lock_until && article.edit_lock_until > new Date()) {
    return res.status(409).json({ error: 'Already locked' });
  }

  const updated = await prisma.aps2024_articles.update({
    where: { id_article: id },
    data: { edit_lock_token: token, edit_lock_until: until },
    select: { id_article: true, edit_lock_token: true, edit_lock_until: true },
  });

  res.json(updated);
});

// Release edit lock
router.post('/:id/unlock', requireAuth, async (req, res) => {
  const id = Number(req.params.id);
  const { token } = req.body as { token?: string };
  const article = await prisma.aps2024_articles.findUnique({ where: { id_article: id } });
  if (!article) return res.status(404).json({ error: 'Not found' });
  if (article.edit_lock_token && article.edit_lock_token !== token) {
    return res.status(409).json({ error: 'Invalid token' });
    }
  const updated = await prisma.aps2024_articles.update({
    where: { id_article: id },
    data: { edit_lock_token: null, edit_lock_until: null },
    select: { id_article: true, edit_lock_token: true, edit_lock_until: true },
  });
  res.json(updated);
});
