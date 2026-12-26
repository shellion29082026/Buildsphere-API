import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import helmet from 'helmet';
import { config } from './config.js';
import { getPool } from './db.js';
import { ApiError, fromDatabase, missing } from './errors.js';
import { openapi } from './openapi.js';
import { routes } from './routes/index.js';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy ? 1 : false);
app.set('query parser', 'simple');
app.use((q, s, next) => {
  const id = randomUUID();
  q.headers['x-request-id'] = id;
  s.setHeader('X-Request-Id', id);
  next();
});
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(
  cors({
    origin: config.origins,
    credentials: true,
    exposedHeaders: ['X-Request-Id', 'Content-Disposition', 'Idempotency-Replayed'],
    maxAge: 600,
  }),
);
app.get('/health', async (_q, s) => {
  try {
    await getPool().query('select 1');
    s.json({ status: 'ok' });
  } catch {
    s.status(503).json({ status: 'database unavailable' });
  }
});
app.get('/openapi.json', (_q, s) => {
  s.json(openapi());
});
app.use(
  '/api/v1',
  (_q, s, next) => {
    s.setHeader('Cache-Control', 'no-store');
    next();
  },
  express.json({ limit: '1mb' }),
  routes,
);
app.use(() => {
  throw missing('Address');
});
app.use((e: any, q: Request, s: Response, _next: NextFunction) => {
  const id = q.headers['x-request-id'];
  const known =
    e instanceof ApiError
      ? e
      : (fromDatabase(e) ??
        (e?.type === 'entity.too.large'
          ? new ApiError(413, 'too_large', 'The request is too large')
          : e?.type?.startsWith?.('entity.') || e?.status === 400
            ? new ApiError(400, 'bad_request', 'The request could not be read')
            : undefined));
  if (!known)
    console.error(
      JSON.stringify({
        level: 'error',
        requestId: id,
        method: q.method,
        path: q.path,
        message: e?.message,
        code: e?.code,
        stack: e?.stack,
      }),
    );
  const r =
    known ??
    new ApiError(500, 'server_error', 'Something went wrong on our side. Try again, and quote the request number if it continues.');
  if (s.headersSent) return s.end();
  s.status(r.status).json({ error: { code: r.code, message: r.message, ...(r.fields && { fields: r.fields }), requestId: id } });
});
