import 'express-session';

declare module 'express-session' {
  interface SessionData {
    user?: {
      id: number;
      role: 'Redacteur' | 'Redacteur-Chef' | 'CVC' | 'Supervisor' | 'Admin';
      topicId?: number | null;
    };
  }
}
