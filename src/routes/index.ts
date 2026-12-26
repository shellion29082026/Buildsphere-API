import { createHash } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { requireAccess, requirePermission } from '../access.js';
import * as auth from '../auth.js';
import { config } from '../config.js';
import { all, one, transaction, type Actor, type Db } from '../db.js';
import { ApiError, bad, conflict, denied, missing } from '../errors.js';
import * as engine from '../engine.js';
import { resources } from '../registry/resources.js';
import * as buying from '../services/buying.js';
import * as company from '../services/company.js';
import * as files from '../services/files.js';
import * as reports from '../services/reports.js';
import * as rules from '../services/rules.js';
import * as site from '../services/site.js';
import { setting, today } from '../services/shared.js';

type Signed = Request & { actor: Actor; family: string; suspended: boolean };
export const routes = Router();
const body = <T extends z.ZodType>(s: T, v: unknown): z.infer<T> => {
  const r = s.safeParse(v ?? {});
  if (r.success) return r.data;
  const f = Object.fromEntries(r.error.issues.map((i) => [i.path.join('.') || 'body', i.message]));
  throw bad(Object.entries(f).map(([k, m]) => `${k}: ${m}`)[0], f);
};
const text = (max = 300) => z.string().trim().min(1, 'Required').max(max);
const id = z.uuid('Not a valid id');
const day = z.iso.date('Use a date such as 2026-12-25');
const ip = (r: Request) => r.ip ?? 'unknown';

// Sign-in. The web portals can keep the refresh token in an HttpOnly cookie by sending "cookie": true.
const cookie = 'bs_refresh';
type Tokens = { refreshToken?: string };
const cookieOptions = {
  httpOnly: true,
  secure: config.production,
  sameSite: config.production ? ('none' as const) : ('lax' as const),
  path: '/api/v1/auth',
  maxAge: config.refreshDays * 864e5,
};
const give = (q: Request, s: Response, r: object) => {
  if ((q.body?.cookie === true || readCookie(q)) && (r as Tokens).refreshToken) {
    s.cookie(cookieFor(q), (r as Tokens).refreshToken, cookieOptions);
    const { refreshToken: _x, ...rest } = r as Tokens;
    return s.json(rest);
  }
  return s.json(r);
};
/** Each portal has its own cookie, so someone can use two portals on the same address. */
const cookieFor = (q: Request) => {
  const p = String(q.headers['x-portal'] ?? '');
  return ['erp', 'contractor', 'supplier', 'client', 'admin'].includes(p) ? `${cookie}_${p}` : cookie;
};
const readCookie = (q: Request) => new RegExp(`(?:^|;\\s*)${cookieFor(q)}=([\\w-]+)`).exec(q.headers.cookie ?? '')?.[1];
/** Other websites cannot add this header, so they cannot use someone's cookie. */
const own = (q: Request) => {
  if (q.headers['x-buildsphere'] !== '1') throw denied('The X-BuildSphere header is missing');
};
const cred = z.object({ identifier: text(200), password: z.string().min(1, 'Required').max(200), cookie: z.boolean().optional() });
routes.post('/auth/login', async (q, s) => {
  const b = body(cred, q.body);
  give(q, s, await auth.login(b.identifier, b.password, ip(q)));
});
routes.post('/auth/code', async (q, s) => {
  await auth.requestCode(body(z.object({ identifier: text(200) }), q.body).identifier, ip(q));
  s.status(202).json({ message: 'If an account exists, a code is on its way' });
});
routes.post('/auth/code/verify', async (q, s) => {
  const b = body(
    z
      .object({
        identifier: text(200).optional(),
        codeToken: z.string().max(2000).optional(),
        code: z.string().regex(/^\d{6}$/, 'The code has 6 digits'),
        cookie: z.boolean().optional(),
      })
      .refine((x) => x.identifier || x.codeToken, 'Send identifier or codeToken'),
    q.body,
  );
  give(q, s, await auth.verifyCode(b, ip(q)));
});
routes.post('/auth/refresh', async (q, s) => {
  const c = readCookie(q);
  if (c) own(q);
  const t = c ?? body(z.object({ refreshToken: text(200) }), q.body).refreshToken;
  give(q, s, await auth.refresh(t));
});
routes.post('/auth/password/forgot', async (q, s) => {
  await auth.forgot(body(z.object({ identifier: text(200) }), q.body).identifier, ip(q));
  s.status(202).json({ message: 'If an account exists, a reset link is on its way' });
});
routes.post('/auth/password/reset', async (q, s) => {
  const b = body(z.object({ code: text(200), password: z.string().max(200) }), q.body);
  await auth.limit(`redeem:${ip(q)}`, 20, 600);
  give(q, s, await auth.redeem('reset', b.code, b.password));
});
routes.post('/auth/invitation/accept', async (q, s) => {
  const b = body(z.object({ code: text(200), name: text(120), password: z.string().max(200) }), q.body);
  await auth.limit(`redeem:${ip(q)}`, 20, 600);
  give(q, s, await auth.redeem('invite', b.code, b.password, b.name));
});
routes.post('/auth/register', async (q, s) => {
  const b = body(
    z.object({
      kind: z.enum(['contractor', 'supplier']),
      company: text(150),
      name: text(120),
      phone: z.string().regex(/^[+\d][\d\s-]{8,17}$/, 'Enter a mobile number'),
      email: z.email().max(200).optional(),
      city: text(80),
      password: z.string().max(200),
    }),
    q.body,
  );
  await auth.register(b, ip(q));
  s.status(202).json({ message: 'Enter the code we sent to your mobile number' });
});

// Everything below needs a signed-in person ------------------------------------------------
routes.use(async (q: Request, _s: Response, next: NextFunction) => {
  const r = await auth.authenticate(q.headers.authorization, String(q.headers['x-request-id']));
  Object.assign(q, r);
  if (r.suspended && q.method !== 'GET' && !q.path.startsWith('/auth/'))
    throw new ApiError(403, 'suspended', 'This company is suspended, so nothing can be changed');
  next();
});
/** Runs a handler in one transaction as the signed-in person. An Idempotency-Key makes a repeated POST return the first answer. */
const run =
  (work: (db: Db, a: Actor, q: Signed) => Promise<unknown>, status = 200) =>
  async (q: Request, s: Response) => {
    const r = q as Signed;
    const key = q.method === 'POST' ? q.headers['idempotency-key'] : undefined;
    if (key !== undefined && (typeof key !== 'string' || !/^[\w-]{8,100}$/.test(key)))
      throw bad('Idempotency-Key must have 8 to 100 letters, digits or dashes');
    const out = await transaction(r.actor, async (db) => {
      if (key) {
        const hash = createHash('sha256')
          .update(`${r.actor.membershipId} ${q.originalUrl} ${JSON.stringify(q.body ?? null)}`)
          .digest('hex');
        const first = await db.query('insert into idempotency_keys (user_id, key, request_hash) values ($1,$2,$3) on conflict do nothing', [
          r.actor.userId,
          key,
          hash,
        ]);
        if (!first.rowCount) {
          const old = await one(db, 'select request_hash, status, response from idempotency_keys where user_id = $1 and key = $2', [
            r.actor.userId,
            key,
          ]);
          if (old!.request_hash !== hash) throw conflict('This Idempotency-Key was used for a different request', 'key_reused');
          return { status: old!.status as number, data: old!.response, repeated: true };
        }
      }
      const data = (await work(db, r.actor, r)) ?? null;
      if (key)
        await db.query('update idempotency_keys set status = $3, response = $4 where user_id = $1 and key = $2', [
          r.actor.userId,
          key,
          status,
          JSON.stringify(data),
        ]);
      return { status, data, repeated: false };
    });
    if (out.repeated) s.setHeader('Idempotency-Replayed', 'true');
    if (out.data === null) return void s.status(204).end();
    s.status(out.status).json(out.data);
  };
const G = (p: string, w: Parameters<typeof run>[0]) => routes.get(p, run(w));
const P = (p: string, w: Parameters<typeof run>[0], st = 201) => routes.post(p, run(w, st));

routes.post('/auth/logout', async (q, s) => {
  await auth.logout((q as Signed).family);
  s.clearCookie(cookieFor(q), { ...cookieOptions, maxAge: undefined })
    .status(204)
    .end();
});
routes.post('/auth/switch', async (q, s) => {
  const r = q as Signed;
  give(
    q,
    s,
    await auth.switchTo(
      r.actor.userId!,
      body(z.object({ membershipId: id, cookie: z.boolean().optional() }), q.body).membershipId,
      r.family,
    ),
  );
});
G('/me', async (db, a) => ({
  user: await one(db, 'select id, name, email, phone, mfa from users where id = $1', [a.userId]),
  portal: a.scope,
  role: a.roleName ?? null,
  approveLimit: a.approveLimit,
  company: a.tenantId
    ? await one(db, 'select id, name, status, time_zone as "timeZone", currency from tenants where id = $1', [a.tenantId])
    : null,
  partner: a.partnerId ? await one(db, 'select id, name, kind, status from partners where id = $1', [a.partnerId]) : null,
  permissions: Object.fromEntries([...a.permissions].map(([k, v]) => [k, [...v]])),
  modules: a.modules ? [...a.modules.keys()] : null,
}));

// Purchasing, stock and contractors
G('/rfqs/:id/comparison', (db, a, q) => buying.compare(db, a, String(q.params.id)));
P('/quotations/:id/order', (db, a, q) =>
  buying.orderFromQuotation(
    db,
    a,
    String(q.params.id),
    body(z.object({ reason: z.string().max(2000).optional(), requisitionId: id.optional() }), q.body),
  ),
);
P('/goods-receipts', (db, a, q) =>
  buying.receiveGoods(
    db,
    a,
    body(
      z.object({
        orderId: id,
        accepted: z.number().min(0).max(1e9),
        rejected: z.number().min(0).max(1e9).optional(),
        reason: z.string().max(500).optional(),
        vehicle: text(40),
        date: day.refine((d) => d <= today(), 'The date is in the future').optional(),
        storeId: id,
        materialId: id.optional(),
      }),
      q.body,
    ),
  ),
);
G('/supplier-invoices/:id/match', async (db, a, q) => {
  requirePermission(a, 'procurement', 'view');
  return rules.matchInvoice(db, a, String(q.params.id));
});
G('/requisitions/:id/checks', async (db, a, q) =>
  rules.requisitionChecks(db, a, await engine.read(db, a, 'requisitions', String(q.params.id))),
);
P('/ra-bills', (db, a, q) =>
  rules.createRaBill(
    db,
    a,
    body(z.object({ orderId: id, measurementIds: z.array(id).min(1).max(500), recovery: z.number().min(0).optional() }), q.body),
  ),
);
G('/stock', async (db, a) => {
  requirePermission(a, 'inventory', 'view');
  return {
    data: await all(
      db,
      `select b.id, m.name as material, m.id as "materialId", s.name as store, s.id as "storeId", b.on_hand as onhand, b.reserved, b.on_hand - b.reserved as available, coalesce((select sum(v.qty) from stock_moves v where v.material_id = m.id and v.to_store_id = s.id and v.status = 'In transit'), 0) as transit, b.reorder, m.unit, m.rate, round(b.on_hand * m.rate, 2) as value, b.on_hand - b.reserved < b.reorder as low from stock_balances b join materials m on m.id = b.material_id join stores s on s.id = b.store_id order by m.name, s.name`,
    ),
  };
});
routes.patch(
  '/stock/:id',
  run(async (db, a, q) => {
    requirePermission(a, 'inventory', 'edit');
    const b = body(z.strictObject({ reserved: z.number().min(0).optional(), reorder: z.number().min(0).optional() }), q.body);
    if (!engine.isId(q.params.id)) throw missing('Stock balance');
    const r = await one(
      db,
      'update stock_balances set reserved = coalesce($2, reserved), reorder = coalesce($3, reorder) where id = $1 returning id, on_hand as onhand, reserved, reorder',
      [q.params.id, b.reserved ?? null, b.reorder ?? null],
    );
    if (!r) throw missing('Stock balance');
    await engine.audit(db, a, 'Changed stock levels', 'stock', r, { after: b });
    return r;
  }),
);
G('/stock/ledger', async (db, a, q) => {
  requirePermission(a, 'inventory', 'view');
  const f = body(z.object({ materialId: id, storeId: id.optional() }), q.query);
  return {
    data: await all(
      db,
      'select l.at, l.qty, l.balance, l.source_type as source, l.source_id as "sourceId", s.name as store, u.name as "by" from stock_ledger l join stores s on s.id = l.store_id left join users u on u.id = l.user_id where l.material_id = $1 and ($2::uuid is null or l.store_id = $2) order by l.id desc limit 200',
      [f.materialId, f.storeId ?? null],
    ),
  };
});
P('/client-invoices/:id/payments', (db, a, q) => {
  const b = body(
    z.object({ amount: z.number().positive(), date: day.refine((d) => d <= today(), 'The date is in the future').optional() }),
    q.body,
  );
  return rules.receivePayment(db, a, String(q.params.id), b.amount, b.date ?? today());
});
// Connects a builder's contractor or supplier to the login that business already uses, and removes that connection again.
for (const [type, kind] of [
  ['contractors', 'contractor'],
  ['suppliers', 'supplier'],
] as const) {
  const record = async (db: Db, a: Actor, q: Request) => {
    requirePermission(a, resources[type].module, 'edit');
    const row = await engine.read(db, a, type, String(q.params.id), true);
    return { row, partner: (await one(db, `select partner_id from ${type} where id = $1`, [row.id]))!.partner_id as string | null };
  };
  routes.post(`/${type}/:id/login`, async (q, _s, next) => {
    await auth.limit(`connect:${(q as unknown as Signed).actor.userId}`, 30, 3600);
    next();
  });
  P(
    `/${type}/:id/login`,
    async (db, a, q) => {
      const b = body(z.object({ identifier: text(200) }), q.body);
      const { row, partner } = await record(db, a, q);
      const p = await one(db, 'select id, name from app.find_partner($1, $2)', [kind, auth.normal(b.identifier)]);
      if (!p)
        throw new ApiError(404, 'not_found', `No confirmed ${kind} account uses this mobile number or email. Ask them to register first.`);
      if (partner && partner !== p.id)
        throw conflict(`This ${kind} is connected to another account. Disconnect it first.`, 'already_connected');
      const other = await one(db, `select name from ${type} where partner_id = $1 and id <> $2`, [p.id, row.id]);
      if (other) throw conflict(`This account is already connected to ${other.name}`, 'already_connected');
      if (!partner) {
        await db.query(`update ${type} set partner_id = $1 where id = $2`, [p.id, row.id]);
        await engine.audit(db, a, 'Connected login', type, row, { after: { business: p.name } });
      }
      return { id: row.id, business: p.name, connected: true };
    },
    200,
  );
  routes.delete(
    `/${type}/:id/login`,
    run(async (db, a, q) => {
      const { row, partner } = await record(db, a, q);
      if (partner) {
        await db.query(`update ${type} set partner_id = null where id = $1`, [row.id]);
        await engine.audit(db, a, 'Disconnected login', type, row);
      }
      return null;
    }),
  );
}
P('/leads/:id/convert', async (db, a, q) => {
  requirePermission(a, 'clients', 'create');
  const l = await engine.read(db, a, 'leads', String(q.params.id), true);
  if (l.status !== 'Won') throw conflict('Mark the lead as won first', 'step_not_allowed');
  const b = body(z.object({ clientName: text(200), phone: text(30) }), q.body);
  if (await one(db, 'select 1 from clients where name = $1', [b.clientName])) throw conflict('This client already exists', 'duplicate');
  return engine.create(db, a, 'clients', { name: b.clientName, contact: l.contact, phone: b.phone, city: l.place, kind: l.kind });
});

// Site
P(
  '/attendance',
  (db, a, q) => {
    const b = body(
      z.object({
        date: day,
        capturedAt: z.iso.datetime({ offset: true }).optional(),
        marks: z
          .array(z.object({ workerId: id, mark: z.enum(['P', 'H', 'A']), method: z.enum(['manual', 'qr', 'gps', 'selfie']).optional() }))
          .min(1)
          .max(1000),
      }),
      q.body,
    );
    return site.markAttendance(db, a, b.date, b.marks, b.capturedAt);
  },
  200,
);
G('/attendance', async (db, a, q) => {
  const f = body(z.object({ from: day, to: day, siteId: id.optional() }), q.query);
  if (f.to < f.from || +new Date(f.to) - +new Date(f.from) > 62 * 864e5) throw bad('Choose a range of up to 62 days', { to: 'Range' });
  return { data: await site.muster(db, a, f.from, f.to, f.siteId) };
});
P(
  '/attendance/approve',
  (db, a, q) => {
    const b = body(z.object({ siteId: id, from: day, to: day }), q.body);
    return site.approveAttendance(db, a, b.siteId, b.from, b.to);
  },
  200,
);
P(
  '/sync',
  (db, a, q) =>
    site.sync(
      db,
      a,
      body(
        z.object({
          entries: z
            .array(
              z.object({
                clientId: z.string().min(8).max(100),
                kind: text(60),
                title: text(300),
                at: z.iso.datetime({ offset: true, local: false }),
                values: z.record(z.string().max(200), z.string().max(5000)),
              }),
            )
            .min(1)
            .max(200),
        }),
        q.body,
      ).entries,
    ),
  200,
);

// Reports, approvals and notifications
G('/dashboard', (db, a) => {
  if (a.scope !== 'staff') throw denied();
  return reports.dashboard(db, a);
});
G('/approvals', async (db, a) => {
  if (a.scope !== 'staff') throw denied();
  return { data: await reports.approvals(db, a) };
});
G('/reports/cost-variance', (db, a, q) => reports.costVariance(db, a, body(z.object({ projectId: id }), q.query).projectId));
G('/reports/cash-flow', (db, a, q) => {
  const f = body(z.object({ from: day, to: day.optional() }), q.query);
  return reports.cashFlow(db, a, f.from, f.to ?? today());
});
G('/reports/:name', async (db, a, q) => {
  const n = String(q.params.name);
  if (!['trial-balance', 'profit-and-loss', 'balance-sheet'].includes(n)) throw missing('Report');
  const f = body(z.object({ from: day.optional(), to: day.optional() }), q.query);
  return reports.accountsReport(db, a, n, f.from ?? null, f.to ?? today());
});
G('/my-builders', async (db) => ({ data: await all(db, 'select id, builder from app.my_builders() order by builder') }));
G('/contractor-projects', async (db, a) => {
  if (a.scope !== 'contractor') throw denied();
  return {
    data: await all(
      db,
      `select project_id as id, app.label('projects', project_id) as name, app.tenant_name(tenant_id) as builder, count(*) as orders, sum(value) as value, min(start_date) as start, max(finish) as finish, round(sum(done * value) / nullif(sum(value), 0)) as done, case when bool_or(status = 'In progress') then 'Active' else 'Closed' end as status from work_orders group by project_id, tenant_id order by name`,
    ),
  };
});
G('/contractor-ledger', async (db, a, q) => {
  const f = body(z.object({ contractorId: id.optional() }), q.query);
  if (a.scope === 'staff') requirePermission(a, 'raBills', 'view');
  else if (a.scope !== 'contractor') throw denied();
  return {
    data: await all(
      db,
      `select b.id, app.label('contractors', b.contractor_id) as contractor, b.number as doc, b.doc_date as date, b.net as billed, case when b.status = 'Paid' then b.net else 0 end as paid, sum(case when b.status = 'Paid' then 0 else b.net end) over (partition by b.contractor_id order by b.doc_date, b.id) as balance from ra_bills b where b.status in ('Approved', 'Paid') and ($1::uuid is null or b.contractor_id = $1) order by b.doc_date desc, b.id desc limit 500`,
      [f.contractorId ?? null],
    ),
  };
});
G('/earnings', async (db, a) => {
  if (a.scope !== 'supplier') throw denied();
  return {
    data: await all(
      db,
      `select i.id, i.number as invoice, o.number as order, app.tenant_name(i.tenant_id) as buyer, i.doc_date as date, i.amount as sale, fee.v as fee, i.amount - fee.v as net, i.due, i.status from supplier_invoices i join purchase_orders o on o.id = i.order_id left join quotations q on q.id = o.quotation_id cross join lateral (select coalesce(round(i.amount / (1 + q.gst / 100) * (select max(c.fee) from commissions c join listings l on l.category = c.category where l.name = o.item and c.status = 'Active' and c.model = 'Share of sale') / 100, 2), 0) as v) fee order by i.doc_date desc limit 500`,
    ),
  };
});
G('/notifications', async (db) => ({
  data: await all(
    db,
    'select id, title, detail, resource, record_id as "recordId", read_at as "readAt", created_at as "createdAt" from notifications order by created_at desc limit 100',
  ),
}));
P(
  '/notifications/read',
  async (db, _a, q) => {
    const b = body(z.object({ ids: z.array(id).max(100).optional() }), q.body);
    const r = await db.query('update notifications set read_at = now() where read_at is null and ($1::uuid[] is null or id = any($1))', [
      b.ids ?? null,
    ]);
    return { read: r.rowCount };
  },
  200,
);
G('/audit', async (db, a, q) => {
  if (a.scope === 'staff') requirePermission(a, 'admin', 'view');
  else if (a.scope !== 'platform') throw denied();
  const f = body(
    z.object({
      resource: z.string().max(60).optional(),
      before: z.coerce.number().int().optional(),
      limit: z.coerce.number().int().min(1).max(500).default(100),
    }),
    q.query,
  );
  return {
    data: await all(
      db,
      'select id, at, user_name as who, scope, action, resource, record_id as "recordId", record_label as record, before, after, note from audit_log where ($1::text is null or resource = $1) and ($2::bigint is null or id < $2) order by id desc limit $3',
      [f.resource ?? null, f.before ?? null, f.limit],
    ),
  };
});

// Company administration
G('/users', async (db, a) => ({ data: await company.people(db, a) }));
P('/users/invite', (db, a, q) =>
  company.invite(
    db,
    a,
    body(
      z.object({
        name: text(120),
        email: z.email().max(200).optional(),
        phone: z
          .string()
          .regex(/^[+\d][\d\s-]{8,17}$/, 'Enter a mobile number')
          .optional(),
        roleId: id.optional(),
        projectIds: z.array(id).max(500).nullable().optional(),
        clientId: id.optional(),
      }),
      q.body,
    ),
  ),
);
routes.patch(
  '/users/:id',
  run(async (db, a, q) =>
    company.changeMember(
      db,
      a,
      String(q.params.id),
      body(
        z.strictObject({
          roleId: id.optional(),
          projectIds: z.array(id).max(500).nullable().optional(),
          status: z.enum(['Active', 'Inactive']).optional(),
        }),
        q.body,
      ),
    ),
  ),
);
const role = z.object({
  name: text(80),
  approveLimit: z.number().min(0).max(1e13),
  offline: z.boolean().default(false),
  permissions: z.record(z.string(), z.array(z.string()).max(10)),
  status: z.enum(['Active', 'Inactive']).optional(),
});
G('/roles', async (db, a) => ({ data: await company.listRoles(db, a) }));
P('/roles', (db, a, q) => company.saveRole(db, a, undefined, body(role, q.body)));
routes.put(
  '/roles/:id',
  run((db, a, q) => company.saveRole(db, a, String(q.params.id), body(role, q.body))),
);
G('/workflows/:id/approvers', async (db, a, q) => ({ data: await company.listSteps(db, a, String(q.params.id)) }));
routes.put(
  '/workflows/:id/approvers',
  run((db, a, q) =>
    company.saveSteps(
      db,
      a,
      String(q.params.id),
      body(
        z.object({
          steps: z
            .array(z.object({ roleId: id, above: z.number().min(0), hours: z.number().int().min(1).max(720) }))
            .min(1)
            .max(10),
        }),
        q.body,
      ).steps,
    ),
  ),
);
const known: Record<string, z.ZodType> = {
  tax: z.strictObject({ gst: z.number().min(0).max(100), tds: z.number().min(0).max(100) }),
  budgetCheck: z.enum(['warn', 'block']),
  allowSelfApproval: z.boolean(),
  postingAccounts: z.partialRecord(
    z.enum(['bank', 'receivable', 'advances', 'inputTax', 'payable', 'retention', 'taxPayable', 'revenue', 'materials', 'subcontract']),
    z.string().max(20),
  ),
};
/** Settings that belong to a module instead of the administrators. */
const settingModule = (k: string) => (k === 'progressSummary' ? 'projects' : 'admin');
const settingKey = (k: string) => {
  if (!/^[a-zA-Z][\w-]{0,59}$/.test(k)) throw missing('Setting');
  return k;
};
G('/settings/:key', async (db, a, q) => {
  const k = settingKey(String(q.params.key));
  if (a.scope === 'staff') {
    requirePermission(a, settingModule(k), 'view');
    return { key: k, value: await setting(db, a.tenantId!, k, null) };
  }
  return {
    key: k,
    value: (await one(db, 'select value from user_settings where user_id = $1 and key = $2', [a.userId, k]))?.value ?? null,
  };
});
routes.put(
  '/settings/:key',
  run(async (db, a, q) => {
    const k = settingKey(String(q.params.key));
    const value = q.body?.value;
    if (value === undefined || JSON.stringify(value).length > 20_000) throw bad('Send a value of up to 20 KB', { value: 'Needed' });
    if (Object.hasOwn(known, k)) body(z.object({ value: known[k] }), { value });
    if (a.scope === 'staff') {
      requirePermission(a, settingModule(k), Object.hasOwn(known, k) ? 'approve' : 'edit');
      await db.query(
        'insert into tenant_settings (tenant_id, key, value) values ($1,$2,$3) on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()',
        [a.tenantId, k, JSON.stringify(value)],
      );
      await engine.audit(db, a, 'Changed a setting', 'settings', undefined, { label: k, after: { value } });
    } else
      await db.query(
        'insert into user_settings (user_id, key, value) values ($1,$2,$3) on conflict (user_id, key) do update set value = excluded.value, updated_at = now()',
        [a.userId, k, JSON.stringify(value)],
      );
    return { key: k, value };
  }),
);

// Platform team
const platform = (a: Actor) => {
  if (a.scope !== 'platform') throw denied();
};
P('/platform/companies', (db, a, q) =>
  company.createCompany(
    db,
    a,
    body(
      z.object({
        name: text(150),
        planId: id,
        city: text(80),
        ownerName: text(120),
        ownerEmail: z.email().max(200),
        hosting: z.enum(['Shared', 'Dedicated']).optional(),
        seats: z.number().int().min(1).max(100_000).optional(),
      }),
      q.body,
    ),
  ),
);
G('/platform/usage', async (db, a) => {
  platform(a);
  return { data: await all(db, 'select * from app.platform_usage()') };
});
G('/platform/team', async (db, a) => {
  platform(a);
  return { data: await all(db, 'select * from app.platform_team()') };
});
G('/platform/plans/:id/modules', async (db, a, q) => {
  platform(a);
  if (!engine.isId(q.params.id)) throw missing('Plan');
  return { data: await all(db, 'select module, access from plan_modules where plan_id = $1 order by module', [q.params.id]) };
});
routes.put(
  '/platform/plans/:id/modules',
  run(async (db, a, q) => {
    platform(a);
    const b = body(z.object({ modules: z.record(z.string().max(40), z.enum(['included', 'addon'])) }), q.body);
    if (!engine.isId(q.params.id) || !(await one(db, 'select 1 from platform_plans where id = $1', [q.params.id]))) throw missing('Plan');
    await db.query('delete from plan_modules where plan_id = $1', [q.params.id]);
    for (const [m, x] of Object.entries(b.modules))
      await db.query('insert into plan_modules (plan_id, module, access) values ($1,$2,$3)', [q.params.id, m, x]);
    await engine.audit(db, a, 'Changed plan modules', 'platformPlans', { id: q.params.id }, { after: b.modules });
    return b;
  }),
);

// Files and history on any record, then the record types themselves -----------------------------
const type = (q: Request) => {
  const k = engine.byPath[String(q.params.type)];
  if (!k) throw missing('Address');
  return k;
};
routes.post('/:type/:id/files', express.raw({ type: () => true, limit: config.maxFileBytes }), async (q, s) => {
  const r = q as unknown as Signed;
  if (!Buffer.isBuffer(q.body)) throw bad('Send the file as the request body, with its Content-Type');
  s.status(201).json(
    await transaction(r.actor, (db) =>
      files.upload(db, r.actor, {
        resource: type(q),
        recordId: String(q.params.id),
        name: String(q.query.name ?? 'file'),
        mime: String(q.headers['content-type'] ?? '').split(';')[0],
        data: q.body,
      }),
    ),
  );
});
G('/:type/:id/files', async (db, a, q) => ({ data: await files.listFiles(db, a, type(q), String(q.params.id)) }));
routes.get('/:type/:id/files/:file', async (q, s) => {
  const r = q as unknown as Signed;
  const f = await transaction(r.actor, (db) => files.download(db, r.actor, type(q), String(q.params.id), String(q.params.file)));
  s.setHeader('Content-Type', f.mime);
  s.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`);
  s.setHeader('Cache-Control', 'private, no-store');
  s.end(f.data);
});
G('/:type/:id/history', async (db, a, q) => ({ data: await engine.history(db, a, type(q), String(q.params.id)) }));
P('/:type/:id/comments', (db, a, q) =>
  engine.comment(db, a, type(q), String(q.params.id), body(z.object({ text: text(2000) }), q.body).text),
);
P('/:type/:id/steps', (db, a, q) => engine.step(db, a, type(q), String(q.params.id), body(z.looseObject({ to: text(60) }), q.body)), 200);
routes.get('/:type', async (q, s) => {
  const r = q as unknown as Signed;
  const k = type(q);
  const { q: search, sort, limit, offset, format, ...filters } = q.query as Record<string, unknown>;
  for (const v of Object.values({ search, sort, limit, offset, format, ...filters }))
    if (v !== undefined && typeof v !== 'string') throw bad('Send each filter once');
  const n = (v: unknown) =>
    v === undefined
      ? undefined
      : Number.isInteger(Number(v))
        ? Number(v)
        : (() => {
            throw bad('limit and offset must be whole numbers');
          })();
  const query = {
    q: search as string,
    sort: sort as string,
    limit: n(limit),
    offset: n(offset),
    filters: filters as Record<string, string>,
  };
  if (format !== 'csv') return void s.json(await transaction(r.actor, (db) => engine.list(db, r.actor, k, query)));
  const res = engine.get(k);
  const out = await transaction(r.actor, async (db) => {
    requireAccess(r.actor, res, 'export');
    const rows = await engine.list(db, r.actor, k, { ...query, limit: 500 }, 'export');
    await engine.audit(db, r.actor, 'Exported', k, undefined, { label: `${rows.data.length} rows` });
    return rows.data as Record<string, any>[];
  });
  const cols = res.fields.filter((f) => !out[0] || f.key in out[0]);
  const cell = (v: any) => {
    let t = v === null || v === undefined ? '' : String(v);
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
    return /[",\n\r]/.test(t) ? `"${t.replaceAll('"', '""')}"` : t;
  };
  s.setHeader('Content-Type', 'text/csv; charset=utf-8');
  s.setHeader('Content-Disposition', `attachment; filename="${engine.kebab(k)}.csv"`);
  s.send(
    '\ufeff' + [cols.map((c) => c.label), ...out.map((row) => cols.map((c) => row[c.key]))].map((x) => x.map(cell).join(',')).join('\r\n'),
  );
});
P('/:type', (db, a, q) => engine.create(db, a, type(q), object(q)));
G('/:type/:id', (db, a, q) => engine.read(db, a, type(q), String(q.params.id)));
routes.patch(
  '/:type/:id',
  run((db, a, q) => engine.update(db, a, type(q), String(q.params.id), object(q))),
);
routes.delete(
  '/:type/:id',
  run(async (db, a, q) => engine.remove(db, a, type(q), String(q.params.id))),
);
const object = (q: Request) => {
  if (!q.body || typeof q.body !== 'object' || Array.isArray(q.body)) throw bad('Send a JSON object');
  return q.body as Record<string, unknown>;
};
