import { Request, Response } from 'express';
import { ArticleState } from '@prisma/client';
import prisma from '../config/database';
import {
  createArticleVersion,
  createFlowLog,
  generateDailyLabel,
  acquireEditLock,
  releaseEditLock,
  verifyEditLock,
  generateSlug,
  logAudit,
} from '../utils/article-helpers';
import { v4 as uuidv4 } from 'uuid';

// CREATE Article
export const createArticle = async (req: Request, res: Response) => {
  try {
    const { title, content, summary, id_topic, categoryIds } = req.body;
    const userId = req.session.userId!;

    // Verify user has access to this topic
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { user_topic_assignment: true, current_role: true },
    });

    const roleName = user?.current_role.name;

    // Check topic access for Redacteur and Redacteur-Chef
    if ((roleName === 'Redacteur' || roleName === 'Redacteur-Chef') && 
        user?.user_topic_assignment?.id_topic !== id_topic) {
      return res.status(403).json({ error: 'Cannot create articles in this topic' });
    }

    const slug = generateSlug(title, uuidv4().split('-')[0]);

    const article = await prisma.$transaction(async (tx) => {
      // Create article
      const newArticle = await tx.aps2024_articles.create({
        data: {
          title,
          slug,
          content,
          summary,
          id_topic,
          state: ArticleState.DRAFT,
          created_by_id: userId,
          is_broadcasted: false,
        },
        include: {
          topic: true,
          created_by: { select: { id_user: true, username: true, first_name: true, last_name: true } },
        },
      });

      // Create initial version
      await createArticleVersion({
        articleId: newArticle.id_article,
        title,
        slug,
        content,
        summary,
        changedById: userId,
        changeNote: 'Initial version',
      });

      // Create categories association
      if (categoryIds && categoryIds.length > 0) {
        await tx.aps2024_article_categories.createMany({
          data: categoryIds.map((catId: number) => ({
            id_article: newArticle.id_article,
            id_category: catId,
          })),
        });
      }

      // Create flow log
      await createFlowLog({
        articleId: newArticle.id_article,
        fromState: ArticleState.DRAFT,
        toState: ArticleState.DRAFT,
        performedBy: userId,
        comment: 'Article created',
      });

      return newArticle;
    });

    await logAudit(userId, 'CREATE_ARTICLE', 'article', article.id_article.toString(), 
      JSON.stringify({ title, topic: id_topic }), req.ip);

    res.status(201).json({ message: 'Article created successfully', article });
  } catch (error) {
    console.error('Error creating article:', error);
    res.status(500).json({ error: 'Failed to create article' });
  }
};

// READ Article by ID
export const getArticleById = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.session.userId!;

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: parseInt(id) },
      include: {
        topic: true,
        created_by: { select: { id_user: true, username: true, first_name: true, last_name: true } },
        assigned_to: { select: { id_user: true, username: true, first_name: true, last_name: true } },
        categories: { include: { aps2024_categories: true } },
        versions: {
          orderBy: { version_number: 'desc' },
          take: 5,
          include: {
            changed_by: { select: { username: true, first_name: true, last_name: true } },
          },
        },
        flow_logs: {
          orderBy: { performed_at: 'desc' },
          take: 10,
          include: {
            aps2024_users: { select: { username: true, first_name: true, last_name: true } },
          },
        },
      },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    // Check topic access
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { user_topic_assignment: true, current_role: true },
    });

    const roleName = user?.current_role.name;

    if ((roleName === 'Redacteur' || roleName === 'Redacteur-Chef') && 
        user?.user_topic_assignment?.id_topic !== article.id_topic) {
      return res.status(403).json({ error: 'Access denied to this article' });
    }

    res.json({ article });
  } catch (error) {
    console.error('Error fetching article:', error);
    res.status(500).json({ error: 'Failed to fetch article' });
  }
};

// LIST Articles with filters
export const listArticles = async (req: Request, res: Response) => {
  try {
    const userId = req.session.userId!;
    const {
      topicId,
      state,
      search,
      categoryId,
      authorId,
      page = 1,
      limit = 20,
    } = req.query;

    // Get user info for access control
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { user_topic_assignment: true, current_role: true },
    });

    const roleName = user?.current_role.name;

    // Build where clause
    const where: any = {};

    // Topic-based access control
    if (roleName === 'Redacteur' || roleName === 'Redacteur-Chef') {
      where.id_topic = user?.user_topic_assignment?.id_topic;
    } else if (topicId) {
      where.id_topic = parseInt(topicId as string);
    }

    if (state) {
      where.state = state as ArticleState;
    }

    if (search) {
      where.OR = [
        { title: { contains: search as string, mode: 'insensitive' } },
        { content: { contains: search as string, mode: 'insensitive' } },
      ];
    }

    if (categoryId) {
      where.categories = {
        some: { id_category: parseInt(categoryId as string) },
      };
    }

    if (authorId) {
      where.created_by_id = parseInt(authorId as string);
    }

    const skip = (parseInt(page as string) - 1) * parseInt(limit as string);
    const take = parseInt(limit as string);

    const [articles, total] = await Promise.all([
      prisma.aps2024_articles.findMany({
        where,
        skip,
        take,
        orderBy: { updated_at: 'desc' },
        include: {
          topic: true,
          created_by: { select: { id_user: true, username: true, first_name: true, last_name: true } },
          assigned_to: { select: { id_user: true, username: true } },
          categories: { include: { aps2024_categories: { select: { id_category: true, name: true } } } },
        },
      }),
      prisma.aps2024_articles.count({ where }),
    ]);

    res.json({
      articles,
      pagination: {
        total,
        page: parseInt(page as string),
        limit: parseInt(limit as string),
        totalPages: Math.ceil(total / parseInt(limit as string)),
      },
    });
  } catch (error) {
    console.error('Error listing articles:', error);
    res.status(500).json({ error: 'Failed to list articles' });
  }
};

// UPDATE Article
export const updateArticle = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { title, content, summary, categoryIds, lockToken, changeNote } = req.body;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    // Verify lock
    if (!lockToken || !(await verifyEditLock(articleId, lockToken))) {
      return res.status(423).json({ error: 'Article is locked or lock token is invalid' });
    }

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
      include: { topic: true },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    // Check permissions
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { user_topic_assignment: true, current_role: true },
    });

    const roleName = user?.current_role.name;

    if ((roleName === 'Redacteur' || roleName === 'Redacteur-Chef') && 
        user?.user_topic_assignment?.id_topic !== article.id_topic) {
      return res.status(403).json({ error: 'Access denied to this article' });
    }

    const slug = title !== article.title ? generateSlug(title, article.id_article.toString()) : article.slug;

    const updatedArticle = await prisma.$transaction(async (tx) => {
      // Update article
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          title: title || article.title,
          content: content || article.content,
          summary: summary !== undefined ? summary : article.summary,
          slug,
        },
        include: {
          topic: true,
          created_by: { select: { id_user: true, username: true, first_name: true, last_name: true } },
          categories: { include: { aps2024_categories: true } },
        },
      });

      // Create new version
      const version = await createArticleVersion({
        articleId,
        title: updated.title,
        slug: updated.slug,
        content: updated.content,
        summary: updated.summary,
        changedById: userId,
        changeNote: changeNote || 'Article updated',
      });

      // Update categories if provided
      if (categoryIds) {
        await tx.aps2024_article_categories.deleteMany({
          where: { id_article: articleId },
        });

        if (categoryIds.length > 0) {
          await tx.aps2024_article_categories.createMany({
            data: categoryIds.map((catId: number) => ({
              id_article: articleId,
              id_category: catId,
            })),
          });
        }
      }

      // Create flow log
      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: article.state,
        performedBy: userId,
        comment: changeNote || 'Article updated',
        relatedVersion: version.id_version,
      });

      return updated;
    });

    await logAudit(userId, 'UPDATE_ARTICLE', 'article', articleId.toString(), 
      JSON.stringify({ title, changeNote }), req.ip);

    res.json({ message: 'Article updated successfully', article: updatedArticle });
  } catch (error) {
    console.error('Error updating article:', error);
    res.status(500).json({ error: 'Failed to update article' });
  }
};

// DELETE Article
export const deleteArticle = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    // Only allow deletion of DRAFT articles by creator or CVC/Admin
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { current_role: true },
    });

    const roleName = user?.current_role.name;

    if (article.state !== ArticleState.DRAFT) {
      return res.status(400).json({ error: 'Only DRAFT articles can be deleted' });
    }

    if (article.created_by_id !== userId && roleName !== 'CVC' && roleName !== 'Admin') {
      return res.status(403).json({ error: 'Only the creator, CVC, or Admin can delete this article' });
    }

    await prisma.aps2024_articles.delete({
      where: { id_article: articleId },
    });

    await logAudit(userId, 'DELETE_ARTICLE', 'article', articleId.toString(), 
      JSON.stringify({ title: article.title }), req.ip);

    res.json({ message: 'Article deleted successfully' });
  } catch (error) {
    console.error('Error deleting article:', error);
    res.status(500).json({ error: 'Failed to delete article' });
  }
};

// ACQUIRE Edit Lock
export const acquireLock = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    const lockToken = await acquireEditLock(articleId, userId);

    if (!lockToken) {
      return res.status(423).json({ error: 'Article is currently being edited by another user' });
    }

    res.json({ message: 'Lock acquired', lockToken });
  } catch (error) {
    console.error('Error acquiring lock:', error);
    res.status(500).json({ error: 'Failed to acquire lock' });
  }
};

// RELEASE Edit Lock
export const releaseLock = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { lockToken } = req.body;
    const articleId = parseInt(id);

    const released = await releaseEditLock(articleId, lockToken);

    if (!released) {
      return res.status(400).json({ error: 'Invalid lock token or lock not found' });
    }

    res.json({ message: 'Lock released' });
  } catch (error) {
    console.error('Error releasing lock:', error);
    res.status(500).json({ error: 'Failed to release lock' });
  }
};

// RESTORE Article Version
export const restoreVersion = async (req: Request, res: Response) => {
  try {
    const { id, versionId } = req.params;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    const version = await prisma.aps2024_article_versions.findUnique({
      where: { id_version: BigInt(versionId) },
    });

    if (!version || version.id_article !== articleId) {
      return res.status(404).json({ error: 'Version not found' });
    }

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    // Check permissions (only CVC and Admin can restore versions)
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { current_role: true },
    });

    if (user?.current_role.name !== 'CVC' && user?.current_role.name !== 'Admin') {
      return res.status(403).json({ error: 'Only CVC and Admin can restore versions' });
    }

    const restoredArticle = await prisma.$transaction(async (tx) => {
      // Update article with version data
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          title: version.title,
          slug: version.slug,
          content: version.content,
          summary: version.summary,
        },
      });

      // Create new version documenting the restore
      const newVersion = await createArticleVersion({
        articleId,
        title: version.title,
        slug: version.slug,
        content: version.content,
        summary: version.summary,
        changedById: userId,
        changeNote: `Restored to version ${version.version_number}`,
      });

      // Create flow log
      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: article.state,
        performedBy: userId,
        comment: `Restored to version ${version.version_number}`,
        relatedVersion: newVersion.id_version,
      });

      return updated;
    });

    await logAudit(userId, 'RESTORE_VERSION', 'article', articleId.toString(), 
      JSON.stringify({ versionId, versionNumber: version.version_number }), req.ip);

    res.json({ message: 'Version restored successfully', article: restoredArticle });
  } catch (error) {
    console.error('Error restoring version:', error);
    res.status(500).json({ error: 'Failed to restore version' });
  }
};
