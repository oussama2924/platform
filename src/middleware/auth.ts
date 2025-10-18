import { Request, Response, NextFunction } from 'express';
import prisma from '../config/database';

export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Unauthorized - Please login' });
  }
  next();
};

export const requireRole = (...allowedRoles: string[]) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.session.userId || !req.session.roleName) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    if (!allowedRoles.includes(req.session.roleName)) {
      return res.status(403).json({ 
        error: 'Forbidden - Insufficient permissions',
        required: allowedRoles,
        current: req.session.roleName
      });
    }

    next();
  };
};

export const checkTopicAccess = async (req: Request, res: Response, next: NextFunction) => {
  const { roleName, userId, topicId: userTopicId } = req.session;

  // CVC and Admin have access to all topics
  if (roleName === 'CVC' || roleName === 'Admin') {
    return next();
  }

  // Redacteur and Redacteur-Chef only access their assigned topic
  if (roleName === 'Redacteur' || roleName === 'Redacteur-Chef') {
    const requestedTopicId = parseInt(req.params.topicId || req.body.id_topic);
    
    if (!userTopicId) {
      return res.status(403).json({ error: 'No topic assigned to user' });
    }

    if (requestedTopicId && requestedTopicId !== userTopicId) {
      return res.status(403).json({ error: 'Access denied to this topic' });
    }
  }

  next();
};
