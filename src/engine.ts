import { allowed, requireAccess, type Action } from './access.js';
import { asCompany, one, type Actor, type Db } from './db.js';
import { bad, conflict, denied, missing } from './errors.js';
import { resources } from './registry/resources.js';
import type { Field, Resource, Step } from './registry/types.js';

export type Row = Record<string, any>;
export type Input = Record<string, any>;
/** Extra rules for a record type. They run inside the same transaction as the change. */
export type Hooks = {
  /** Why the general "create" is closed, and where to go instead. */
  noCreate?: string;
  noEdit?: string;
  beforeCreate?: (db: Db, a: Actor, values: Row, input: Input) => Promise<void>;
  afterCreate?: (db: Db, a: Actor, row: Row, input: Input) => Promise<void>;
  /** Return a different status to override the step, for example while more approvals are needed. */
  /** Hides a step that this person cannot take, or that has its own address. onStep still checks it. */
  offers?: (a: Actor, row: Row, step: Step) => boolean;
  onStep?: (db: Db, a: Actor, row: Row, step: Step, input: Input) => Promise<string | void>;
};
export const hooks: Record<string, Hooks> = {};

export const get = (key: string): Resource => {
  const r = Object.hasOwn(resources, key) ? resources[key] : undefined;
  if (!r) throw missing('Record type');
  return r;
};
export const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
export const byPath = Object.fromEntries(Object.keys(resources).map((k) => [kebab(k), k]));
const q = (s: string) => `"${s}"`;
const hidden = (a: Actor, r: Resource) => r.portal?.[a.scope]?.hide ?? [];
const visible = (a: Actor, r: Resource) =>
  r.fields.filter((f) => !hidden(a, r).includes(f.key) && !(a.scope === 'client' && f.key === 'clientVisible'));
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v: unknown): v is string => typeof v === 'string' && uuid.test(v);

/** The SQL that reads one field. Only names from the registry ever reach the query text. */
function expression(a: Actor, f: Field, r?: Resource): string {
  if (f.calc) return f.calc;
  if (f.type === 'status') return r?.status?.sql ? `(${r.status.sql})` : 't.status';
  if (f.type === 'ref') {
    if (a.scope !== 'staff' && a.scope !== 'platform' && f.ref !== 'dispatches') return `app.label('${f.ref}', t.${q(f.column!)})`;
    const target = resources[f.ref!];
    const label = target.fields.find((x: Field) => x.key === target.label)!;
    return `(select x.${q(label.column!)}::text from ${target.table} x where x.id = t.${q(f.column!)})`;
  }
  return `t.${q(f.column!)}`;
}
function select(a: Actor, r: Resource) {
  const cols = visible(a, r).flatMap((f) => [
    `${expression(a, f, r)} as ${q(f.key)}`,
    ...(f.type === 'ref' ? [`t.${q(f.column!)} as ${q(f.key + 'Id')}`] : []),
  ]);
  return `t.id, ${cols.join(', ')}, t.version, t.created_at as "createdAt", t.updated_at as "updatedAt"`;
}
export const nextSteps = (r: Resource, row: Row) => r.status?.flow[row.status] ?? [];
const keys = new Map(Object.entries(resources).map(([k, r]) => [r, k]));
const present = (a: Actor, r: Resource, row: Row) => {
  const key = keys.get(r)!;
  const can = (s: Step) =>
    (a.scope === 'staff'
      ? a.trusted || allowed(a, r.module, stepAction(row.status, s))
      : a.scope === 'platform' || !!r.portal?.[a.scope]?.can.includes('a')) &&
    (hooks[key]?.offers?.(a, row, s) ?? true);
  return { ...row, steps: nextSteps(r, row).filter(can) };
};

export type ListQuery = { q?: string; sort?: string; limit?: number; offset?: number; filters?: Record<string, string> };
export async function list(db: Db, a: Actor, key: string, query: ListQuery = {}, action: Action = 'view') {
  const r = get(key);
  requireAccess(a, r, action);
  const fields = visible(a, r);
  const values: unknown[] = [];
  const where: string[] = [];
  const bind = (v: unknown) => `$${values.push(v)}`;
  for (const [k, raw] of Object.entries(query.filters ?? {})) {
    const id = k.endsWith('Id') && fields.find((f) => f.type === 'ref' && f.key === k.slice(0, -2));
    const f = id || fields.find((x) => x.key === k);
    const range = !f && /^(.+)(From|To)$/.exec(k);
    const rf = range && fields.find((x) => x.key === range[1] && x.type === 'date');
    if (id) {
      if (!isId(raw)) throw bad(`${k} is not a valid id`);
      where.push(`t.${q(id.column!)} = ${bind(raw)}`);
    } else if (rf) {
      if (!/^\d{4}-\d\d-\d\d$/.test(raw)) throw bad(`${k} must be a date such as 2026-12-25`);
      where.push(`t.${q(rf.column!)} ${range![2] === 'From' ? '>=' : '<='} ${bind(raw)}`);
    } else if (f) where.push(`${expression(a, f, r)}::text = any(${bind(raw.split(',').map((s) => s.trim()))})`);
    else throw bad(`${k} is not a field of ${r.one}`);
  }
  if (query.q) {
    const p = bind(`%${query.q.replace(/[\\%_]/g, '\\$&')}%`);
    where.push(
      `(${fields
        .filter((f) => ['text', 'option', 'ref', 'long', 'status'].includes(f.type))
        .map((f) => `${expression(a, f, r)} ilike ${p}`)
        .join(' or ')})`,
    );
  }
  const desc = query.sort?.startsWith('-');
  const sortKey = query.sort?.replace(/^-/, '');
  const sf = sortKey && sortKey !== 'createdAt' ? fields.find((f) => f.key === sortKey) : undefined;
  if (sortKey && sortKey !== 'createdAt' && !sf) throw bad(`Cannot sort by ${sortKey}`);
  const order = sf
    ? `${expression(a, sf, r)} ${desc ? 'desc' : 'asc'} nulls last, t.id`
    : `t.created_at ${sortKey && !desc ? 'asc' : 'desc'}, t.id`;
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 500),
    offset = Math.max(query.offset ?? 0, 0);
  const w = where.length ? `where ${where.join(' and ')}` : '';
  const total = (await one<{ n: number }>(db, `select count(*) as n from ${r.table} t ${w}`, values))!.n;
  const rows = (await db.query(`select ${select(a, r)} from ${r.table} t ${w} order by ${order} limit ${limit} offset ${offset}`, values))
    .rows;
  return { data: rows.map((x) => present(a, r, x)), total, limit, offset };
}
export async function read(db: Db, a: Actor, key: string, id: string, lock = false): Promise<Row> {
  const r = get(key);
  requireAccess(a, r, 'view');
  if (!isId(id)) throw missing(cap(r.one));
  if (lock) await db.query(`select 1 from ${r.table} where id = $1 for update`, [id]);
  const row = await one(db, `select ${select(a, r)} from ${r.table} t where t.id = $1`, [id]);
  if (!row) throw missing(cap(r.one));
  return present(a, r, row);
}
export const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Portal users cannot read the builder's contractor, supplier or client list, but they may link to their own entry in it. */
async function ownId(db: Db, a: Actor, f: Field, v: string) {
  if (!isId(v) || a.scope === 'staff' || a.scope === 'platform') return false;
  if (f.ref === 'clients') return v === a.clientId;
  if (f.ref === 'contractors') return !!(await one(db, 'select 1 from app.my_contractors() as id where id = $1', [v]));
  return f.ref === 'suppliers' && !!(await one(db, 'select 1 from app.my_suppliers() as id where id = $1', [v]));
}
/** Checks and converts input. Links can be given as an id (projectId) or by name (project). */
export async function clean(db: Db, a: Actor, r: Resource, input: Input, partial: boolean): Promise<Row> {
  const out: Row = {};
  const errors: Record<string, string> = {};
  const known = new Set(['id', 'version', 'status', 'steps', 'createdAt', 'updatedAt', 'reason']);
  for (const f of r.fields) {
    known.add(f.key);
    known.add(f.key + 'Id');
    if (f.calc || f.type === 'status') continue;
    if (hidden(a, r).includes(f.key)) {
      if (f.required && !partial) errors[f.key] = `${f.label} cannot be set here`;
      continue;
    }
    let v = f.type === 'ref' && input[f.key + 'Id'] !== undefined ? input[f.key + 'Id'] : input[f.key];
    if (v === undefined) {
      if (f.required && !partial) errors[f.key] = `${f.label} is required`;
      continue;
    }
    if (v === null || v === '') {
      if (f.required) errors[f.key] = `${f.label} is required`;
      else out[f.column!] = f.type === 'bool' ? false : null;
      continue;
    }
    if (f.type === 'ref') {
      if (typeof v !== 'string') {
        errors[f.key] = `${f.label} is not valid`;
        continue;
      }
      const target = resources[f.ref!];
      const label = target.fields.find((x: Field) => x.key === target.label)!;
      const mine = await ownId(db, a, f, v);
      if (mine) {
        out[f.column!] = v;
        continue;
      }
      const hit = isId(v)
        ? await db.query(`select id from ${target.table} where id = $1`, [v])
        : await db.query(`select id from ${target.table} where ${q(label.column!)}::text = $1 limit 2`, [v]);
      if (hit.rows.length !== 1)
        errors[f.key] = hit.rows.length
          ? `More than one ${target.one} has this name. Send ${f.key}Id.`
          : `This ${target.one} was not found`;
      else out[f.column!] = hit.rows[0].id;
    } else if (['money', 'num', 'pct'].includes(f.type)) {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
      if (!Number.isFinite(n) || Math.abs(n) > 1e13) errors[f.key] = `${f.label} must be a number`;
      else if (n < 0 && !f.negative) errors[f.key] = `${f.label} cannot be below 0`;
      else if (f.type === 'pct' && n > 100) errors[f.key] = `${f.label} must be from 0 to 100`;
      else out[f.column!] = f.type === 'money' ? Math.round((n + Number.EPSILON) * 100) / 100 : n;
    } else if (f.type === 'date') {
      const d = typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? new Date(v + 'T00:00:00Z') : undefined;
      if (!d || Number.isNaN(+d) || d.toISOString().slice(0, 10) !== v) errors[f.key] = `${f.label} must be a date such as 2026-12-25`;
      else out[f.column!] = v;
    } else if (f.type === 'bool') {
      if (typeof v !== 'boolean') errors[f.key] = `${f.label} must be true or false`;
      else out[f.column!] = v;
    } else {
      v = String(v).trim();
      const max = f.type === 'long' ? 5000 : 300;
      if (typeof input[f.key] === 'object') errors[f.key] = `${f.label} is not valid`;
      else if (v.length > max) errors[f.key] = `${f.label} can have at most ${max} characters`;
      else if (!v && f.required) errors[f.key] = `${f.label} is required`;
      else out[f.column!] = v;
    }
  }
  for (const [x, y] of [
    ['from', 'to'],
    ['start', 'finish'],
    ['start', 'due'],
  ]) {
    const fx = r.fields.find((f) => f.key === x && f.type === 'date'),
      fy = r.fields.find((f) => f.key === y && f.type === 'date');
    if (fx && fy && out[fx.column!] && out[fy.column!] && out[fy.column!] < out[fx.column!])
      errors[y] = `${fy.label} is before ${fx.label.toLowerCase()}`;
  }
  const extra = Object.keys(input).filter((k) => !known.has(k) && !passThrough.has(k));
  if (extra.length) errors[extra[0]] = `${extra[0]} is not a field of ${r.one}`;
  if (Object.keys(errors).length) throw bad(Object.values(errors)[0], errors);
  return out;
}
/** Inputs that hooks read and that are not columns. */
export const passThrough = new Set(['companyId', 'requisitionId', 'exceptionReason', 'measurementIds', 'accepted']);

export async function audit(
  db: Db,
  a: Actor,
  action: string,
  resource: string,
  row: Row | undefined,
  more: { before?: unknown; after?: unknown; note?: string; label?: string } = {},
) {
  const r = resources[resource];
  await db.query(
    `insert into audit_log (tenant_id, partner_id, user_id, user_name, scope, action, resource, record_id, record_label, before, after, note, request_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [
      a.tenantId ?? row?.tenantId ?? null,
      a.partnerId ?? null,
      a.userId ?? null,
      a.name,
      a.scope,
      action,
      resource,
      row?.id ?? null,
      more.label ?? (r ? String(row?.[r.label] ?? '') : null),
      more.before ? JSON.stringify(more.before) : null,
      more.after ? JSON.stringify(more.after) : null,
      more.note ?? null,
      a.requestId ?? null,
    ],
  );
}
/** Numbers shared by every company. All other documents use the company's own series. */
const shared: Record<string, [prefix: string, sequence: string]> = {
  tickets: ['TK-', 'ticket_number'],
  planInvoices: ['BS-', 'plan_invoice_number'],
  dataRequests: ['DX-', 'data_request_number'],
};
export const nextNumber = async (db: Db, tenantId: string, resource: string) => {
  const s = shared[resource];
  return s
    ? s[0] + (await one<{ n: string }>(db, `select nextval('${s[1]}')::text as n`))!.n
    : (await one<{ n: string }>(db, 'select app.next_number($1, $2) as n', [tenantId, resource]))!.n;
};

/** Portal users act inside a builder's company, which comes from the order, request or invoice they link to. */
async function companyOf(db: Db, a: Actor, r: Resource, values: Row): Promise<string | undefined> {
  if (a.tenantId) return a.tenantId;
  for (const col of ['order_id', 'rfq_id', 'contractor_id', 'holder_id', 'supplier_id']) {
    const f = r.fields.find((x) => x.column === col);
    if (!f || !values[col]) continue;
    const t = await one(db, `select tenant_id from ${resources[f.ref!].table} where id = $1`, [values[col]]);
    if (t) return t.tenant_id;
    if (a.partnerId) return (await one(db, `select app.partner_company($1) as t`, [values[col]]))?.t;
  }
}
export async function insert(db: Db, a: Actor, key: string, values: Row, status?: string): Promise<string> {
  const r = get(key);
  const v: Row = { ...values };
  if (r.owner === 'tenant') {
    v.tenant_id = await companyOf(db, a, r, values);
    if (!v.tenant_id) throw bad('Link this to an order or company first');
  }
  if (r.owner === 'tenant-billing' && !v.tenant_id) throw bad('Choose a company');
  if (r.owner === 'partner' || r.owner === 'shared' || key === 'quotations') {
    if (a.partnerId) v.partner_id = a.partnerId;
    if (r.owner === 'shared') v.tenant_id ??= a.tenantId;
  }
  const no = r.fields.find((f) => f.key === 'no' && !f.calc);
  if (no && !v[no.column!]) v[no.column!] = await nextNumber(db, v.tenant_id, key);
  if (status) v.status = status;
  v.created_by = v.updated_by = a.userId ?? null;
  const cols = Object.keys(v);
  return (await one<{ id: string }>(
    db,
    `insert into ${r.table} (${cols.map(q).join(', ')}) values (${cols.map((_, i) => `$${i + 1}`).join(', ')}) returning id`,
    Object.values(v),
  ))!.id;
}
export async function create(db: Db, a: Actor, key: string, input: Input): Promise<Row> {
  const r = get(key);
  requireAccess(a, r, 'create');
  const h = hooks[key];
  if (h?.noCreate) throw conflict(h.noCreate, 'use_other_endpoint');
  const auto = r.fields.find((f) => f.key === 'no' && !f.calc);
  const src: Input = { ...input };
  // Portal users are linked to their own business, whatever they send.
  // Suppliers and architects use their own numbers for invoices and drawings.
  if (auto && !(['supplierInvoices', 'drawings'].includes(key) && src.no)) src.no = '(auto)';
  if (a.scope === 'supplier' || a.scope === 'contractor')
    for (const f of r.fields) if (f.ref === 'suppliers' || f.ref === 'contractors') src[f.key + 'Id'] = await ownRecord(db, r, src, f.ref);
  if (a.scope === 'client') for (const f of r.fields) if (f.ref === 'clients') src[f.key + 'Id'] = a.clientId;
  if (a.scope !== 'staff') for (const [k, v] of Object.entries(portalDefaults[key]?.(a) ?? {})) src[k] = v;
  let values = await clean(db, a, r, src, false);
  if (auto && values[auto.column!] === '(auto)') delete values[auto.column!];
  await h?.beforeCreate?.(db, a, values, src);
  values = { ...values };
  if (r.owner === 'tenant-billing' || (r.owner === 'shared' && a.scope === 'platform')) {
    if (!isId(src.companyId) || !(await one(db, 'select 1 from tenants where id = $1', [src.companyId])))
      throw bad('Choose a company', { company: 'Choose a company' });
    values.tenant_id = src.companyId;
  }
  const id = await insert(db, a, key, values, values.status);
  const row = await read(db, a, key, id);
  await audit(db, a, 'Created', key, { ...row, tenantId: values.tenant_id }, { after: strip(row) });
  await h?.afterCreate?.(db, a, row, src);
  return read(db, a, key, id);
}
const localDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
/** Values the API sets itself when a portal user adds a record. What they send for these is ignored. */
const portalDefaults: Record<string, (a: Actor) => Input> = {
  changes: (a) => ({ by: a.name, cost: 0, days: 0 }),
  complaints: () => ({ raised: localDay(), owner: 'Project manager' }),
  measurements: () => ({ accepted: 0, by: 'Not checked' }),
  messages: (a) => ({ from: a.name }),
  tickets: () => ({ raised: localDay(), owner: 'Support desk' }),
  disputes: () => ({ raised: localDay() }),
};
async function ownRecord(db: Db, r: Resource, src: Input, kind: string): Promise<string> {
  const order = r.fields.find((f) => f.column === 'order_id');
  const table = kind === 'suppliers' ? 'suppliers' : 'contractors';
  const col = kind === 'suppliers' ? 'supplier_id' : 'contractor_id';
  if (order) {
    const target = resources[order.ref!];
    const label = target.fields.find((x: Field) => x.key === target.label)!;
    const v = src.orderId ?? src.order;
    if (v) {
      const o = await one(db, `select ${col} as id from ${target.table} where ${isId(v) ? 'id' : q(label.column!)}::text = $1`, [
        String(v),
      ]);
      if (o) return o.id;
    }
    throw bad('Choose one of your orders', { order: 'Choose one of your orders' });
  }
  const mine = (await db.query(`select id from app.my_${table}() as id`)).rows;
  const given = src[`${kind === 'suppliers' ? 'supplier' : r.fields.find((f) => f.ref === 'contractors')!.key}Id`];
  if (given && mine.some((m) => m.id === given)) return given;
  if (!given && mine.length === 1) return mine[0].id;
  throw bad(mine.length ? 'Choose the builder this is for' : 'No builder has added you yet');
}
const strip = (row: Row) => {
  const { steps: _s, createdAt: _c, updatedAt: _u, ...rest } = row;
  return rest;
};

/** Once a document is decided it stays as it was. Corrections go through returns, reversals or new records. */
const settled = new Set([
  'requisitions',
  'raBills',
  'vouchers',
  'moves',
  'grns',
  'measurements',
  'budgetRevisions',
  'orders',
  'supplierInvoices',
  'clientInvoices',
  'payrolls',
  'payrollLines',
  'boqs',
  'changes',
  'amendments',
  'overtime',
  'advances',
  'attendanceFixes',
  'dailyReports',
  'quotations',
  'counts',
  'estimates',
  'quotes',
  'leaves',
  'periods',
  'bills',
  'incidents',
]);
const editable = new Set(['Draft', 'Returned', 'Waiting', 'New', 'Open', 'Planned', 'Received', 'Due']);
export async function update(db: Db, a: Actor, key: string, id: string, input: Input): Promise<Row> {
  const r = get(key);
  requireAccess(a, r, 'edit');
  const h = hooks[key];
  if (h?.noEdit) throw conflict(h.noEdit, 'use_other_endpoint');
  const before = await read(db, a, key, id, true);
  if (input.version !== undefined && input.version !== before.version)
    throw conflict('Someone changed this record after you opened it. Load it again and repeat your change.', 'changed');
  if (input.status !== undefined && input.status !== before.status)
    throw bad('Change the status through the steps of this record', { status: 'Use POST /steps' });
  if (settled.has(key) && r.status && !editable.has(before.status))
    throw conflict(`This ${r.one} is ${before.status.toLowerCase()} and can no longer be edited`, 'settled');
  if (key === 'vouchers' && (await one(db, 'select source_id from vouchers where id = $1', [id]))?.source_id)
    throw conflict('This voucher comes from another document. Change it there.', 'settled');
  if (
    r.status &&
    (await one(
      db,
      `select 1 from approval_decisions where resource = $1 and record_id = $2 and id > coalesce((select max(id) from approval_decisions where resource = $1 and record_id = $2 and decision = 'Returned'), 0) limit 1`,
      [key, id],
    ))
  )
    throw conflict('Someone has already approved a step. Return it before editing.', 'settled');
  const values = await clean(db, a, r, input, true);
  if (a.scope !== 'staff' && a.scope !== 'platform')
    for (const f of r.fields)
      if (['suppliers', 'contractors', 'clients', 'workOrders', 'orders', 'rfqs'].includes(f.ref ?? '')) delete values[f.column!];
  if (a.scope === 'supplier' && key === 'reviews') for (const c of Object.keys(values)) if (c !== 'reply') delete values[c];
  const cols = Object.keys(values);
  if (!cols.length) return before;
  await db.query(
    `update ${r.table} set ${cols.map((c, i) => `${q(c)} = $${i + 2}`).join(', ')}, version = version + 1, updated_at = now(), updated_by = $${cols.length + 2} where id = $1`,
    [id, ...Object.values(values), a.userId ?? null],
  );
  const after = await read(db, a, key, id);
  const diff = (x: Row, y: Row) =>
    Object.fromEntries(
      Object.keys(y)
        .filter((k) => !['steps', 'version', 'updatedAt'].includes(k) && JSON.stringify(x[k]) !== JSON.stringify(y[k]))
        .map((k) => [k, x[k]]),
    );
  await audit(db, a, 'Edited', key, after, { before: diff(before, after), after: diff(after, before) });
  return after;
}
const stepAction = (from: string, s: Step): Action =>
  from === 'Waiting' || ['Approved', 'Posted', 'Reversed', 'Verified', 'Paid', 'Returned', 'Rejected', 'Current'].includes(s.to)
    ? 'approve'
    : from === 'Draft' || from === 'Returned'
      ? 'submit'
      : 'edit';
export async function step(db: Db, a: Actor, key: string, id: string, input: Input): Promise<Row> {
  const r = get(key);
  requireAccess(a, r, 'view');
  const before = await read(db, a, key, id, true);
  const s = nextSteps(r, before).find((x) => x.to === input.to);
  if (!s)
    throw conflict(
      `A ${r.one} that is ${String(before.status ?? 'without a status').toLowerCase()} cannot become ${String(input.to).toLowerCase()}`,
      'step_not_allowed',
    );
  if (a.scope === 'staff') requireAccess(a, r, stepAction(before.status, s));
  else requireAccess(a, r, 'submit');
  const note = typeof input.reason === 'string' ? input.reason.trim().slice(0, 2000) : '';
  if (s.reason && !note) throw bad('Give a reason', { reason: 'Give a reason' });
  const to = (await hooks[key]?.onStep?.(db, a, before, s, { ...input, reason: note })) ?? s.to;
  if (to !== before.status) await setStatus(db, a, key, id, to);
  const after = await read(db, a, key, id).catch(() => ({ ...before, status: to, steps: [] }) as Row);
  await audit(
    db,
    a,
    to === before.status ? `${s.label}, one step of several` : `${before.status} changed to ${to}`,
    key,
    { ...after, tenantId: undefined },
    { before: { status: before.status }, after: { status: to }, note },
  );
  return after;
}
export const setStatus = (db: Db, a: Actor, key: string, id: string, to: string) =>
  db.query(`update ${get(key).table} set status = $2, version = version + 1, updated_at = now(), updated_by = $3 where id = $1`, [
    id,
    to,
    a.userId ?? null,
  ]);
export async function remove(db: Db, a: Actor, key: string, id: string) {
  const r = get(key);
  requireAccess(a, r, 'delete');
  const row = await read(db, a, key, id, true);
  if (
    ['numbering', 'accounts', 'periods', 'workflows', 'tenants'].includes(key) ||
    (r.status && settled.has(key) && row.status !== 'Draft')
  )
    throw conflict(`This ${r.one} is part of the record and cannot be deleted`, 'settled');
  const done = await db.query(`delete from ${r.table} where id = $1`, [id]);
  if (!done.rowCount) throw denied();
  await audit(db, a, 'Deleted', key, row, { before: strip(row) });
}
export async function history(db: Db, a: Actor, key: string, id: string) {
  const row = await read(db, a, key, id);
  const sql = `select at, user_name as who, action as what, note, before, after from audit_log where resource = $1 and record_id = $2 order by id desc limit 200`;
  if (a.scope !== 'contractor' && a.scope !== 'supplier' && a.scope !== 'client') return (await db.query(sql, [key, id])).rows;
  const r = get(key);
  const t = r.owner === 'tenant' ? (await one(db, `select tenant_id from ${r.table} where id = $1`, [id]))?.tenant_id : undefined;
  // Portal users see each step, its reason and comments, but not the changed values.
  const rows = t ? await asCompany(db, a, t, async () => (await db.query(sql, [key, row.id])).rows) : (await db.query(sql, [key, id])).rows;
  return rows.map(({ before: _b, after: _a, ...x }) => x);
}
export async function comment(db: Db, a: Actor, key: string, id: string, text: string) {
  const row = await read(db, a, key, id);
  if (!text?.trim()) throw bad('Write a comment', { text: 'Write a comment' });
  const r = get(key);
  const t =
    a.tenantId ?? (r.owner === 'tenant' ? (await one(db, `select tenant_id from ${r.table} where id = $1`, [id]))?.tenant_id : undefined);
  await audit(db, a, 'Commented', key, { ...row, tenantId: t }, { note: text.trim().slice(0, 2000) });
}
