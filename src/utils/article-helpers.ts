import { ArticleState } from '@prisma/client';
import prisma from '../config/database';
import { v4 as uuidv4 } from 'uuid';
import slugify from 'slugify';

export interface CreateVersionInput {
  articleId: number;
  title: string;
  slug: string;
  content: string;
  summary?: string;
  changedById: number;
  changeNote?: string;
}

export interface CreateFlowLogInput {
  articleId: number;
  fromState: ArticleState;
  toState: ArticleState;
  performedBy: number;
  comment?: string;
  relatedVersion?: bigint;
}

export async function createArticleVersion(input: CreateVersionInput) {
  // Get the current max version number for this article
  const maxVersion = await prisma.aps2024_article_versions.findFirst({
    where: { id_article: input.articleId },
    orderBy: { version_number: 'desc' },
    select: { version_number: true },
  });

  const newVersionNumber = (maxVersion?.version_number || 0) + 1;

  return await prisma.aps2024_article_versions.create({
    data: {
      id_article: input.articleId,
      version_number: newVersionNumber,
      title: input.title,
      slug: input.slug,
      content: input.content,
      summary: input.summary || null,
      changed_by_id: input.changedById,
      change_note: input.changeNote || null,
    },
  });
}

export async function createFlowLog(input: CreateFlowLogInput) {
  return await prisma.aps2024_article_flow_logs.create({
    data: {
      id_article: input.articleId,
      from_state: input.fromState,
      to_state: input.toState,
      performed_by: input.performedBy,
      comment: input.comment || null,
      related_version: input.relatedVersion || null,
    },
  });
}

export async function generateDailyLabel(): Promise<string> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  // Atomic increment of daily counter using raw SQL for proper locking
  const result = await prisma.$executeRaw`
    INSERT INTO aps2024_daily_label_counter (date, counter)
    VALUES (${today}, 1)
    ON CONFLICT (date) 
    DO UPDATE SET counter = aps2024_daily_label_counter.counter + 1
    RETURNING counter
  `;

  // Get the updated counter
  const counterRecord = await prisma.aps2024_daily_label_counter.findUnique({
    where: { date: today },
  });

  const counter = counterRecord?.counter || 1;
  const dateStr = today.toISOString().split('T')[0].replace(/-/g, '');
  const counterStr = counter.toString().padStart(3, '0');

  return `${dateStr}-${counterStr}`;
}

export async function acquireEditLock(articleId: number, userId: number): Promise<string | null> {
  const lockToken = uuidv4();
  const lockDuration = 30 * 60 * 1000; // 30 minutes
  const lockedUntil = new Date(Date.now() + lockDuration);

  try {
    // Check if article has an active lock
    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
      select: { edit_lock_token: true, edit_lock_until: true },
    });

    if (article?.edit_lock_token && article.edit_lock_until && article.edit_lock_until > new Date()) {
      // Lock is active
      return null;
    }

    // Create or update lock
    await prisma.$transaction(async (tx) => {
      // Update article with lock
      await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          edit_lock_token: lockToken,
          edit_lock_until: lockedUntil,
        },
      });

      // Create lock record
      await tx.aps2024_edit_locks.upsert({
        where: { id_article: articleId },
        create: {
          id_article: articleId,
          locked_by: userId,
          lock_token: lockToken,
          locked_until: lockedUntil,
        },
        update: {
          locked_by: userId,
          lock_token: lockToken,
          locked_until: lockedUntil,
        },
      });
    });

    return lockToken;
  } catch (error) {
    console.error('Error acquiring edit lock:', error);
    return null;
  }
}

export async function releaseEditLock(articleId: number, lockToken: string): Promise<boolean> {
  try {
    const article = await prisma.aps2024_articles.findUnique({
      where: { id_article: articleId },
      select: { edit_lock_token: true },
    });

    if (article?.edit_lock_token !== lockToken) {
      return false;
    }

    await prisma.$transaction(async (tx) => {
      await tx.aps2024_articles.update({
        where: { id_article: articleId },
        data: {
          edit_lock_token: null,
          edit_lock_until: null,
        },
      });

      await tx.aps2024_edit_locks.deleteMany({
        where: { id_article: articleId },
      });
    });

    return true;
  } catch (error) {
    console.error('Error releasing edit lock:', error);
    return false;
  }
}

export async function verifyEditLock(articleId: number, lockToken: string): Promise<boolean> {
  const article = await prisma.aps2024_articles.findUnique({
    where: { id_article: articleId },
    select: { edit_lock_token: true, edit_lock_until: true },
  });

  if (!article?.edit_lock_token || !article.edit_lock_until) {
    return false;
  }

  return article.edit_lock_token === lockToken && article.edit_lock_until > new Date();
}

export function generateSlug(title: string, uniqueSuffix?: string): string {
  const baseSlug = slugify(title, {
    lower: true,
    strict: true,
    remove: /[*+~.()'"!:@]/g,
  });
  
  return uniqueSuffix ? `${baseSlug}-${uniqueSuffix}` : baseSlug;
}

export async function logAudit(
  userId: number | null,
  action: string,
  objectType?: string,
  objectId?: string,
  details?: string,
  ipAddress?: string
) {
  await prisma.aps2024_audit_logs.create({
    data: {
      user_id: userId,
      action,
      object_type: objectType,
      object_id: objectId,
      details,
      ip_address: ipAddress,
    },
  });
}
