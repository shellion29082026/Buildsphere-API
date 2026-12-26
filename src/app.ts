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
/** Says in plain words what is missing, without showing any address, login or password. */
const databaseProblem = (e: any) => {
  const code = String(e?.code ?? '');
  if (code === 'ERR_INVALID_URL') return 'DATABASE_URL is not a valid address. Special characters in the password must be URL-encoded';
  if (['ENOTFOUND', 'EAI_AGAIN'].includes(code)) return 'The host name in DATABASE_URL was not found';
  if (['ECONNREFUSED', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENETUNREACH'].includes(code) || /timeout/i.test(e?.message ?? ''))
    return 'The database did not answer. Check the host and port in DATABASE_URL';
  if (['28P01', '28000'].includes(code) || /password|tenant or user not found/i.test(e?.message ?? ''))
    return 'The database refused the login in DATABASE_URL';
  if (code === '3D000') return 'The database named in DATABASE_URL does not exist';
  if (/certificate/i.test(e?.message ?? '')) return "The database's certificate was not accepted";
  return 'The database refused the connection. See the API logs';
};
app.get('/health', async (_q, s) => {
  const fail = (problem: string) => s.status(503).json({ status: 'not ready', problem });
  if (!process.env.DATABASE_URL) return fail('DATABASE_URL is not set');
  if ((process.env.JWT_SECRET ?? '').length < 32) return fail('JWT_SECRET is not set, or has fewer than 32 characters');
  try {
    const { rows } = await getPool().query("select to_regclass('public.users') is not null as ready");
    if (!rows[0].ready) return fail('The database has no tables yet. Run "npm run db:migrate"');
    return s.json({ status: 'ok' });
  } catch (e: any) {
    console.error(JSON.stringify({ level: 'error', message: `Health check: ${e?.message}`, code: e?.code }));
    return fail(databaseProblem(e));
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
