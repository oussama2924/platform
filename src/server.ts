import 'dotenv/config';
import express from 'express';
import session from 'express-session';
import RedisStoreFactory from 'connect-redis';
import Redis from 'ioredis';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { router as articlesRouter } from './routes/articles.js';
import { router as workflowRouter } from './routes/workflow.js';
import { router as jobsRouter } from './routes/jobs.js';
import { scheduleCleanupStaleLocks } from './jobs/cleanupLocks.js';

const app = express();

app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') ?? true, credentials: true }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());

const redisUrl = process.env.REDIS_URL || 'redis://127.0.0.1:6379';
const redisClient = new Redis(redisUrl);
const RedisStore = RedisStoreFactory(session);

app.use(
  session({
    store: new RedisStore({ client: redisClient }),
    name: 'aps.sid',
    secret: process.env.SESSION_SECRET || 'dev_secret_change_me',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    },
  })
);

app.get('/health', (_req, res) => res.json({ ok: true }));

app.use('/api/articles', articlesRouter);
app.use('/api/workflow', workflowRouter);
app.use('/api/jobs', jobsRouter);

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`APS Editorial Suite API listening on :${port}`);
});

// start cron jobs
scheduleCleanupStaleLocks();
