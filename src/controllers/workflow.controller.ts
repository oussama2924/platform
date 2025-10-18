import { Request, Response } from 'express';
import { ArticleState } from '@prisma/client';
import prisma from '../config/database';
import {
  createArticleVersion,
  createFlowLog,
  generateDailyLabel,
  logAudit,
} from '../utils/article-helpers';

// SUBMIT Article to Redacteur-Chef
export const submitToRC = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { comment } = req.body;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
      include: { topic: true },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    // Only DRAFT articles can be submitted
    if (article.state !== ArticleState.DRAFT && article.state !== ArticleState.SENT_BACK_TO_REDACTEUR) {
      return res.status(400).json({ error: 'Article must be in DRAFT state to submit' });
    }

    // Only the creator can submit
    if (article.created_by_id !== userId) {
      return res.status(403).json({ error: 'Only the article creator can submit' });
    }

    // Find a Redacteur-Chef for the same topic
    const redacteurChef = await prisma.aps2024_users.findFirst({
      where: {
        current_role: { name: 'Redacteur-Chef' },
        user_topic_assignment: { id_topic: article.id_topic },
      },
    });

    const updatedArticle = await prisma.$transaction(async (tx) => {
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          state: ArticleState.SUBMITTED_TO_RC,
          assigned_to_id: redacteurChef?.id_user || null,
        },
        include: {
          topic: true,
          created_by: { select: { username: true, first_name: true, last_name: true } },
          assigned_to: { select: { username: true, first_name: true, last_name: true } },
        },
      });

      // Create flow log
      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: ArticleState.SUBMITTED_TO_RC,
        performedBy: userId,
        comment: comment || 'Submitted to Redacteur-Chef',
      });

      return updated;
    });

    await logAudit(userId, 'SUBMIT_TO_RC', 'article', articleId.toString(), 
      JSON.stringify({ comment }), req.ip);

    res.json({ message: 'Article submitted to Redacteur-Chef', article: updatedArticle });
  } catch (error) {
    console.error('Error submitting article:', error);
    res.status(500).json({ error: 'Failed to submit article' });
  }
};

// REDACTEUR-CHEF: Start Review
export const startRCReview = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
      include: { topic: true },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (article.state !== ArticleState.SUBMITTED_TO_RC) {
      return res.status(400).json({ error: 'Article must be submitted to RC' });
    }

    // Verify user is RC for this topic
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { user_topic_assignment: true, current_role: true },
    });

    if (user?.current_role.name !== 'Redacteur-Chef' || 
        user?.user_topic_assignment?.id_topic !== article.id_topic) {
      return res.status(403).json({ error: 'Access denied' });
    }

    const updatedArticle = await prisma.$transaction(async (tx) => {
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          state: ArticleState.RC_REVIEW,
          assigned_to_id: userId,
        },
      });

      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: ArticleState.RC_REVIEW,
        performedBy: userId,
        comment: 'Redacteur-Chef started review',
      });

      return updated;
    });

    await logAudit(userId, 'START_RC_REVIEW', 'article', articleId.toString(), null, req.ip);

    res.json({ message: 'Review started', article: updatedArticle });
  } catch (error) {
    console.error('Error starting review:', error);
    res.status(500).json({ error: 'Failed to start review' });
  }
};

// REDACTEUR-CHEF: Send Back to Redacteur
export const sendBackToRedacteur = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { comment, corrections } = req.body;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    if (!comment) {
      return res.status(400).json({ error: 'Comment is required when sending back' });
    }

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
      include: { topic: true, created_by: true },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (article.state !== ArticleState.RC_REVIEW && article.state !== ArticleState.SUBMITTED_TO_RC) {
      return res.status(400).json({ error: 'Invalid article state' });
    }

    // Verify user is RC or CVC
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { current_role: true },
    });

    const roleName = user?.current_role.name;
    if (roleName !== 'Redacteur-Chef' && roleName !== 'CVC') {
      return res.status(403).json({ error: 'Access denied' });
    }

    const updatedArticle = await prisma.$transaction(async (tx) => {
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          state: ArticleState.SENT_BACK_TO_REDACTEUR,
          assigned_to_id: article.created_by_id,
        },
        include: {
          created_by: { select: { username: true, first_name: true, last_name: true } },
        },
      });

      // If corrections are provided, create a new version
      if (corrections) {
        await createArticleVersion({
          articleId,
          title: corrections.title || article.title,
          slug: article.slug,
          content: corrections.content || article.content,
          summary: corrections.summary !== undefined ? corrections.summary : article.summary,
          changedById: userId,
          changeNote: `Corrections by ${roleName}: ${comment}`,
        });
      }

      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: ArticleState.SENT_BACK_TO_REDACTEUR,
        performedBy: userId,
        comment: `Sent back: ${comment}`,
      });

      return updated;
    });

    await logAudit(userId, 'SEND_BACK_TO_REDACTEUR', 'article', articleId.toString(), 
      JSON.stringify({ comment, hasCorrections: !!corrections }), req.ip);

    res.json({ message: 'Article sent back to Redacteur', article: updatedArticle });
  } catch (error) {
    console.error('Error sending back article:', error);
    res.status(500).json({ error: 'Failed to send back article' });
  }
};

// REDACTEUR-CHEF: Validate and Send to CVC
export const validateAndSendToCVC = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { comment } = req.body;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
      include: { topic: true },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (article.state !== ArticleState.RC_REVIEW) {
      return res.status(400).json({ error: 'Article must be in RC_REVIEW state' });
    }

    // Verify user is RC
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { user_topic_assignment: true, current_role: true },
    });

    if (user?.current_role.name !== 'Redacteur-Chef') {
      return res.status(403).json({ error: 'Only Redacteur-Chef can validate' });
    }

    // Find a CVC user
    const cvc = await prisma.aps2024_users.findFirst({
      where: { current_role: { name: 'CVC' } },
    });

    const updatedArticle = await prisma.$transaction(async (tx) => {
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          state: ArticleState.SUBMITTED_TO_CVC,
          assigned_to_id: cvc?.id_user || null,
        },
        include: {
          topic: true,
          assigned_to: { select: { username: true, first_name: true, last_name: true } },
        },
      });

      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: ArticleState.SUBMITTED_TO_CVC,
        performedBy: userId,
        comment: comment || 'Validated by RC and sent to CVC',
      });

      return updated;
    });

    await logAudit(userId, 'VALIDATE_SEND_TO_CVC', 'article', articleId.toString(), 
      JSON.stringify({ comment }), req.ip);

    res.json({ message: 'Article validated and sent to CVC', article: updatedArticle });
  } catch (error) {
    console.error('Error validating article:', error);
    res.status(500).json({ error: 'Failed to validate article' });
  }
};

// CVC: Start Review
export const startCVCReview = async (req: Request, res: Response) => {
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

    if (article.state !== ArticleState.SUBMITTED_TO_CVC) {
      return res.status(400).json({ error: 'Article must be submitted to CVC' });
    }

    // Verify user is CVC
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { current_role: true },
    });

    if (user?.current_role.name !== 'CVC') {
      return res.status(403).json({ error: 'Only CVC can review' });
    }

    const updatedArticle = await prisma.$transaction(async (tx) => {
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          state: ArticleState.CVC_REVIEW,
          assigned_to_id: userId,
        },
      });

      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: ArticleState.CVC_REVIEW,
        performedBy: userId,
        comment: 'CVC started review',
      });

      return updated;
    });

    await logAudit(userId, 'START_CVC_REVIEW', 'article', articleId.toString(), null, req.ip);

    res.json({ message: 'CVC review started', article: updatedArticle });
  } catch (error) {
    console.error('Error starting CVC review:', error);
    res.status(500).json({ error: 'Failed to start CVC review' });
  }
};

// CVC: Send Back to RC
export const sendBackToRC = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { comment, corrections } = req.body;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    if (!comment) {
      return res.status(400).json({ error: 'Comment is required when sending back' });
    }

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
      include: { topic: true },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (article.state !== ArticleState.CVC_REVIEW && article.state !== ArticleState.SUBMITTED_TO_CVC) {
      return res.status(400).json({ error: 'Invalid article state' });
    }

    // Find RC for this topic
    const redacteurChef = await prisma.aps2024_users.findFirst({
      where: {
        current_role: { name: 'Redacteur-Chef' },
        user_topic_assignment: { id_topic: article.id_topic },
      },
    });

    const updatedArticle = await prisma.$transaction(async (tx) => {
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          state: ArticleState.RC_REVIEW,
          assigned_to_id: redacteurChef?.id_user || null,
        },
      });

      if (corrections) {
        await createArticleVersion({
          articleId,
          title: corrections.title || article.title,
          slug: article.slug,
          content: corrections.content || article.content,
          summary: corrections.summary !== undefined ? corrections.summary : article.summary,
          changedById: userId,
          changeNote: `Corrections by CVC: ${comment}`,
        });
      }

      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: ArticleState.RC_REVIEW,
        performedBy: userId,
        comment: `Sent back to RC: ${comment}`,
      });

      return updated;
    });

    await logAudit(userId, 'SEND_BACK_TO_RC', 'article', articleId.toString(), 
      JSON.stringify({ comment, hasCorrections: !!corrections }), req.ip);

    res.json({ message: 'Article sent back to Redacteur-Chef', article: updatedArticle });
  } catch (error) {
    console.error('Error sending back to RC:', error);
    res.status(500).json({ error: 'Failed to send back to RC' });
  }
};

// CVC: Validate (Ready to Broadcast)
export const validateForBroadcast = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { comment } = req.body;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (article.state !== ArticleState.CVC_REVIEW) {
      return res.status(400).json({ error: 'Article must be in CVC_REVIEW state' });
    }

    const updatedArticle = await prisma.$transaction(async (tx) => {
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          state: ArticleState.READY_TO_BROADCAST,
        },
      });

      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: ArticleState.READY_TO_BROADCAST,
        performedBy: userId,
        comment: comment || 'Validated by CVC - Ready to broadcast',
      });

      return updated;
    });

    await logAudit(userId, 'VALIDATE_FOR_BROADCAST', 'article', articleId.toString(), 
      JSON.stringify({ comment }), req.ip);

    res.json({ message: 'Article validated and ready to broadcast', article: updatedArticle });
  } catch (error) {
    console.error('Error validating article:', error);
    res.status(500).json({ error: 'Failed to validate article' });
  }
};

// BROADCAST Article (with atomic label generation)
export const broadcastArticle = async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { medium, comment } = req.body;
    const userId = req.session.userId!;
    const articleId = parseInt(id);

    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
    });

    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }

    if (article.state !== ArticleState.READY_TO_BROADCAST) {
      return res.status(400).json({ error: 'Article must be ready to broadcast' });
    }

    // Verify user is CVC
    const user = await prisma.aps2024_users.findUnique({
      where: { id_user: userId },
      include: { current_role: true },
    });

    if (user?.current_role.name !== 'CVC') {
      return res.status(403).json({ error: 'Only CVC can broadcast articles' });
    }

    // ATOMIC TRANSACTION: Generate label, create broadcast, update article
    const result = await prisma.$transaction(async (tx) => {
      // Generate daily label atomically
      const label = await generateDailyLabel();

      // Update article
      const updated = await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          state: ArticleState.BROADCASTED,
          is_broadcasted: true,
          label,
          published_at: new Date(),
        },
        include: {
          topic: true,
          created_by: { select: { username: true, first_name: true, last_name: true } },
        },
      });

      // Create broadcast record
      const broadcast = await tx.aps2024_broadcasts.create({
        data: {
          id_article: articleId,
          label,
          broadcasted_by: userId,
          medium: medium || 'website',
        },
      });

      // Create flow log
      await createFlowLog({
        articleId,
        fromState: article.state,
        toState: ArticleState.BROADCASTED,
        performedBy: userId,
        comment: comment || `Broadcasted with label ${label}`,
      });

      return { article: updated, broadcast, label };
    });

    await logAudit(userId, 'BROADCAST_ARTICLE', 'article', articleId.toString(), 
      JSON.stringify({ label: result.label, medium }), req.ip);

    res.json({ 
      message: 'Article broadcasted successfully', 
      article: result.article,
      broadcast: result.broadcast,
      label: result.label,
    });
  } catch (error) {
    console.error('Error broadcasting article:', error);
    res.status(500).json({ error: 'Failed to broadcast article' });
  }
};
