import { randomUUID } from 'node:crypto';
import { sendCode, normal } from '../auth.js';
import { actions, modules, requirePermission } from '../access.js';
import { all, one, setActor, system, type Actor, type Db } from '../db.js';
import { ApiError, bad, conflict, denied, missing } from '../errors.js';
import { audit, isId } from '../engine.js';

const V = 'view',
  full = [...actions] as string[];
const w = ['view', 'create', 'edit', 'submit'];
/** Starting roles for a new company. An administrator can change them. */
export const defaultRoles: { name: string; limit: number; offline: boolean; can: Record<string, string[]> }[] = [
  { name: 'Director', limit: 1e11, offline: false, can: Object.fromEntries(Object.keys(modules).map((m) => [m, full])) },
  {
    name: 'Project manager',
    limit: 2_500_000,
    offline: true,
    can: {
      projects: [...w, 'delete', 'approve', 'export'],
      dailyReports: [...w, 'approve', 'export'],
      attendance: [...w, 'approve', 'export'],
      workforce: [V, 'approve'],
      requisitions: [...w, 'approve', 'export'],
      goodsReceipt: [V, 'export'],
      inventory: [V, 'export'],
      procurement: [V, 'create', 'edit', 'export'],
      contractors: [...w, 'approve'],
      measurements: [...w, 'approve', 'export'],
      raBills: [V, 'create', 'approve', 'export'],
      budget: [...w, 'export'],
      quality: [...w, 'approve', 'export'],
      incidents: [...w, 'approve'],
      documents: [...w, 'export'],
      drawings: [...w, 'approve', 'export'],
      clients: [V],
      equipment: w,
      messages: w,
      ai: [V, 'edit', 'approve'],
      support: w,
    },
  },
  {
    name: 'Site engineer',
    limit: 0,
    offline: true,
    can: {
      projects: [V, 'edit', 'create'],
      dailyReports: [...w, 'export'],
      attendance: w,
      requisitions: w,
      goodsReceipt: [V, 'create'],
      inventory: [V, 'create'],
      measurements: [...w, 'approve'],
      contractors: [V, 'create'],
      quality: w,
      incidents: [V, 'create'],
      documents: [V, 'create'],
      drawings: [V, 'export'],
      equipment: w,
      workforce: [V],
      messages: w,
      support: w,
    },
  },
  {
    name: 'Purchase manager',
    limit: 1_000_000,
    offline: false,
    can: {
      projects: [V],
      requisitions: [...w, 'approve', 'export'],
      procurement: [...w, 'approve', 'export'],
      goodsReceipt: [V, 'export'],
      inventory: [V, 'export'],
      documents: [V],
      support: w,
    },
  },
  {
    name: 'Store keeper',
    limit: 0,
    offline: true,
    can: {
      projects: [V],
      requisitions: w,
      goodsReceipt: [V, 'create', 'export'],
      inventory: [...w, 'export'],
      procurement: [V],
      support: w,
    },
  },
  {
    name: 'Accountant',
    limit: 500_000,
    offline: false,
    can: {
      projects: [V],
      finance: [...w, 'approve', 'export'],
      accounting: [...w, 'approve', 'export'],
      payments: [V, 'create', 'approve', 'export'],
      raBills: [V, 'approve', 'export'],
      procurement: [V, 'edit', 'approve', 'export'],
      contractors: [V],
      budget: [V, 'export'],
      clients: [V, 'edit'],
      workforce: [V, 'export'],
      attendance: [V],
      support: w,
    },
  },
  {
    name: 'Safety officer',
    limit: 0,
    offline: true,
    can: {
      projects: [V],
      quality: [...w, 'approve', 'export'],
      incidents: [...w, 'approve', 'export'],
      ai: [...w, 'approve', 'export'],
      documents: [V, 'create'],
      attendance: [V],
      support: w,
    },
  },
];
const series: [string, string, string, number][] = [
  ['quotes', 'Client quotation', 'QT-', 4],
  ['complaints', 'Complaint', 'CF-', 4],
  ['dailyReports', 'Daily report', 'DR-', 4],
  ['issues', 'Risk or issue', 'IS-', 4],
  ['changes', 'Change request', 'CR-', 4],
  ['boqs', 'BOQ', 'BOQ-', 3],
  ['estimates', 'Estimate', 'ES-', 4],
  ['budgetRevisions', 'Budget revision', 'BR-', 4],
  ['payrolls', 'Payroll run', 'PY-', 4],
  ['payrollLines', 'Wage slip', 'WS-', 4],
  ['agreements', 'Agreement', 'AG-', 4],
  ['workOrders', 'Work order', 'WO-', 4],
  ['amendments', 'Work order amendment', 'WA-', 4],
  ['measurements', 'Measurement', 'ME-', 4],
  ['raBills', 'RA bill', 'RA-', 4],
  ['moves', 'Stock movement', 'SM-', 4],
  ['counts', 'Stock count', 'SC-', 4],
  ['requisitions', 'Purchase requisition', 'PR-', 4],
  ['rfqs', 'Request for quotation', 'RFQ-', 4],
  ['quotations', 'Quotation', 'Q-', 4],
  ['orders', 'Purchase order', 'PO-', 4],
  ['grns', 'Goods received note', 'GRN-', 4],
  ['supplierInvoices', 'Supplier invoice', 'SI-', 4],
  ['disputes', 'Return or dispute', 'DP-', 4],
  ['vouchers', 'Voucher', 'V-', 5],
  ['bills', 'Supplier bill', 'BL-', 4],
  ['clientInvoices', 'Client invoice', 'INV-', 4],
  ['taxes', 'Tax entry', 'TX-', 4],
  ['mbook', 'Measurement book', 'MB-', 4],
  ['maintenance', 'Service job', 'SV-', 4],
  ['breakdowns', 'Breakdown', 'BD-', 4],
  ['rentals', 'Rental contract', 'RC-', 4],
  ['inspections', 'Inspection', 'IR-', 4],
  ['ncrs', 'Non-conformance', 'NC-', 4],
  ['safetyChecks', 'Safety check', 'SF-', 4],
  ['permits', 'Work permit', 'WPM-', 4],
  ['incidents', 'Incident', 'IN-', 4],
  ['drawings', 'Drawing', 'D-', 4],
  ['transmittals', 'Transmittal', 'TR-', 4],
  ['dispatches', 'Load', 'LD-', 4],
];
export const chart: [string, string, string, string][] = [
  ['1001', 'Bank accounts', 'Current assets', 'Asset'],
  ['1002', 'Cash in hand', 'Current assets', 'Asset'],
  ['1010', 'Receivable from clients', 'Current assets', 'Asset'],
  ['1020', 'Material stock', 'Current assets', 'Asset'],
  ['1030', 'Advances to contractors', 'Current assets', 'Asset'],
  ['1040', 'Retention receivable', 'Current assets', 'Asset'],
  ['1050', 'Input GST', 'Current assets', 'Asset'],
  ['1200', 'Equipment, net', 'Fixed assets', 'Asset'],
  ['2001', 'Payable to vendors', 'Current liabilities', 'Liability'],
  ['2010', 'Retention payable', 'Current liabilities', 'Liability'],
  ['2020', 'Advances from clients', 'Current liabilities', 'Liability'],
  ['2030', 'GST and TDS payable', 'Current liabilities', 'Liability'],
  ['2100', 'Term loan', 'Long-term liabilities', 'Liability'],
  ['3001', 'Share capital', 'Equity', 'Equity'],
  ['3010', 'Retained earnings', 'Equity', 'Equity'],
  ['4001', 'Contract revenue', 'Income', 'Income'],
  ['4010', 'Scrap sales', 'Income', 'Income'],
  ['5001', 'Materials', 'Direct cost', 'Expense'],
  ['5010', 'Labour', 'Direct cost', 'Expense'],
  ['5020', 'Subcontract', 'Direct cost', 'Expense'],
  ['5030', 'Equipment running', 'Direct cost', 'Expense'],
  ['5100', 'Salaries', 'Overhead', 'Expense'],
  ['5110', 'Site overhead', 'Overhead', 'Expense'],
  ['5120', 'Depreciation', 'Overhead', 'Expense'],
  ['5130', 'Interest', 'Finance cost', 'Expense'],
];
const flows: [string, string, [string, number, number][]][] = [
  [
    'Purchase requisition',
    'Purchase requisition',
    [
      ['Project manager', 0, 24],
      ['Purchase manager', 200_000, 24],
      ['Director', 2_500_000, 48],
    ],
  ],
  [
    'Contractor bill',
    'RA bill',
    [
      ['Project manager', 0, 48],
      ['Accountant', 0, 48],
      ['Director', 2_500_000, 48],
    ],
  ],
  ['Budget revision', 'Budget revision', [['Director', 0, 72]]],
  [
    'Payment run',
    'Payment voucher',
    [
      ['Accountant', 0, 24],
      ['Director', 100_000, 24],
    ],
  ],
];

/** Gives a new company its roles, numbering, approval steps, chart of accounts and open periods. */
export async function setUpCompany(db: Db, tenantId: string) {
  const ids: Record<string, string> = {};
  for (const r of defaultRoles) {
    const id = (await one(db, 'insert into roles (tenant_id, name, approve_limit, offline) values ($1,$2,$3,$4) returning id', [
      tenantId,
      r.name,
      r.limit,
      r.offline,
    ]))!.id;
    ids[r.name] = id;
    for (const [m, a] of Object.entries(r.can))
      await db.query('insert into role_permissions (role_id, module, actions) values ($1,$2,$3)', [id, m, [...new Set(a)]]);
  }
  for (const [r, d, p, n] of series)
    await db.query('insert into number_series (tenant_id, resource, doc, prefix, width) values ($1,$2,$3,$4,$5)', [tenantId, r, d, p, n]);
  for (const c of chart)
    await db.query('insert into accounts (tenant_id, code, name, account_group, type) values ($1,$2,$3,$4,$5)', [tenantId, ...c]);
  for (const [name, applies, steps] of flows) {
    const f = await one(
      db,
      `insert into workflows (tenant_id, name, applies, limit_value, late, running, status) values ($1,$2,$3,$4,$5,0,'Active') returning id`,
      [tenantId, name, applies, steps[0][1], steps[0][2]],
    );
    for (const [i, [role, above, hours]] of steps.entries())
      await db.query('insert into workflow_steps (tenant_id, workflow_id, position, role_id, above, hours) values ($1,$2,$3,$4,$5,$6)', [
        tenantId,
        f!.id,
        i + 1,
        ids[role],
        above,
        hours,
      ]);
  }
  await openPeriods(db, tenantId, new Date().getFullYear());
  return ids;
}
export async function openPeriods(db: Db, tenantId: string, year: number) {
  for (let m = 0; m < 12; m++) {
    const from = new Date(Date.UTC(year, m, 1)),
      to = new Date(Date.UTC(year, m + 1, 0));
    const d = (x: Date) => x.toISOString().slice(0, 10);
    const name = from.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    await db.query(
      `insert into periods (tenant_id, name, from_date, to_date, entries, open, by_person, status) select $1,$2,$3,$4,0,0,'Not closed','Open' where not exists (select 1 from periods where tenant_id = $1 and from_date = $3)`,
      [tenantId, name, d(from), d(to)],
    );
  }
}

export type NewCompany = {
  name: string;
  planId: string;
  city: string;
  ownerName: string;
  ownerEmail: string;
  hosting?: 'Shared' | 'Dedicated';
  seats?: number;
};
export async function createCompany(db: Db, a: Actor, i: NewCompany) {
  if (a.scope !== 'platform') throw denied();
  const plan = isId(i.planId) ? await one(db, 'select id, users from platform_plans where id = $1', [i.planId]) : undefined;
  if (!plan) throw bad('Choose a plan', { planId: 'Not found' });
  await setActor(db, system);
  const t = await one(db, 'insert into tenants (name, plan_id, city, hosting, seats) values ($1,$2,$3,$4,$5) returning id, name, status', [
    i.name,
    i.planId,
    i.city,
    i.hosting ?? 'Shared',
    i.seats ?? plan.users,
  ]);
  await setActor(db, { ...a, scope: 'staff', tenantId: t!.id });
  const roles = await setUpCompany(db, t!.id);
  await setActor(db, system);
  await addPerson(db, { name: i.ownerName, email: i.ownerEmail }, { scope: 'staff', tenantId: t!.id, roleId: roles.Director });
  await setActor(db, a);
  await audit(db, a, 'Created company', 'tenants', { id: t!.id, name: t!.name });
  return t;
}
async function addPerson(
  db: Db,
  p: { name: string; email?: string; phone?: string },
  m: { scope: 'staff' | 'client'; tenantId: string; roleId?: string; clientId?: string; projectIds?: string[] | null },
) {
  const id = normal(p.email ?? p.phone ?? '');
  let u = await one(db, 'select * from users where lower(email) = $1 or phone = $1', [id]);
  const isNew = !u;
  u ??= await one(db, `insert into users (name, email, phone, status) values ($1,$2,$3,'Invited') returning *`, [
    p.name,
    p.email?.toLowerCase() ?? null,
    p.phone ? normal(p.phone) : null,
  ]);
  if (
    await one(db, `select 1 from memberships where user_id = $1 and tenant_id = $2 and scope = $3 and status = 'Active'`, [
      u.id,
      m.tenantId,
      m.scope,
    ])
  )
    throw conflict('This person already belongs to your company', 'duplicate');
  const x = await one(
    db,
    `insert into memberships (id, user_id, scope, tenant_id, role_id, client_id, project_ids) values ($1,$2,$3,$4,$5,$6,$7) on conflict (user_id, tenant_id) where scope = 'staff' do update set role_id = excluded.role_id, project_ids = excluded.project_ids, status = 'Active' returning id`,
    [randomUUID(), u.id, m.scope, m.tenantId, m.roleId ?? null, m.clientId ?? null, m.projectIds ?? null],
  );
  if (isNew || u.status === 'Invited') await sendCode(db, u, 'invite', 7 * 24 * 60);
  return { membershipId: x!.id as string, userId: u.id as string, invited: isNew || u.status === 'Invited' };
}
const checkProjects = async (db: Db, ids?: string[] | null) => {
  if (!ids) return;
  const n = (await one(db, 'select count(*) as n from projects where id = any($1::uuid[])', [ids]))!.n;
  if (n !== new Set(ids).size) throw bad('A project was not found', { projectIds: 'Not found' });
};
/** Stops people from handing out more access than they have. */
async function checkRole(db: Db, a: Actor, roleId: string) {
  const r = isId(roleId) ? await one(db, `select name, approve_limit, status from roles where id = $1`, [roleId]) : undefined;
  if (!r || r.status !== 'Active') throw bad('Choose a role', { roleId: 'Not found' });
  for (const p of await all(db, 'select module, actions from role_permissions where role_id = $1', [roleId]))
    for (const x of p.actions)
      if (!a.permissions.get(p.module)?.has(x)) throw denied(`You cannot give a role that can do more than you (${p.module}: ${x})`);
  if (r.approve_limit > a.approveLimit) throw denied('You cannot give a role with a higher approval limit than yours');
  return r;
}
export type Invite = { name: string; email?: string; phone?: string; roleId?: string; projectIds?: string[] | null; clientId?: string };
export async function invite(db: Db, a: Actor, i: Invite) {
  requirePermission(a, 'admin', 'create');
  if (!i.email && !i.phone) throw bad('Enter an email or mobile number', { email: 'Needed' });
  if (i.clientId) {
    if (!isId(i.clientId) || !(await one(db, 'select 1 from clients where id = $1', [i.clientId])))
      throw bad('This client was not found', { clientId: 'Not found' });
  } else {
    await checkRole(db, a, i.roleId ?? '');
    await checkProjects(db, i.projectIds);
    const t = await one(
      db,
      `select seats, (select count(*) from memberships where tenant_id = $1 and scope = 'staff' and status = 'Active') as used from tenants where id = $1`,
      [a.tenantId],
    );
    if (t!.used >= t!.seats) throw new ApiError(403, 'plan_limit', `Your plan allows ${t!.seats} users`);
  }
  await setActor(db, system);
  const r = await addPerson(
    db,
    i,
    i.clientId
      ? { scope: 'client', tenantId: a.tenantId!, clientId: i.clientId }
      : { scope: 'staff', tenantId: a.tenantId!, roleId: i.roleId, projectIds: i.projectIds },
  );
  await setActor(db, a);
  await audit(db, a, 'Invited', 'users', { id: r.userId }, { label: i.name });
  return r;
}
export const people = async (db: Db, a: Actor) => {
  requirePermission(a, 'admin', 'view');
  return all(
    db,
    `select m.id as "membershipId", u.id as "userId", u.name, u.email, u.phone, m.scope as portal, r.name as role, m.role_id as "roleId", m.project_ids as "projectIds", u.mfa, u.last_active as "lastActive", case when m.status = 'Inactive' then 'Inactive' else u.status end as status from memberships m join users u on u.id = m.user_id left join roles r on r.id = m.role_id where m.tenant_id = $1 order by u.name`,
    [a.tenantId],
  );
};
export async function changeMember(
  db: Db,
  a: Actor,
  id: string,
  i: { roleId?: string; projectIds?: string[] | null; status?: 'Active' | 'Inactive' },
) {
  requirePermission(a, 'admin', 'edit');
  const m = isId(id) ? await one(db, 'select * from memberships where id = $1 for update', [id]) : undefined;
  if (!m) throw missing('Person');
  if (m.user_id === a.userId) throw conflict('You cannot change your own access', 'own_access');
  if (m.role_id) await checkRole(db, a, m.role_id);
  if (i.roleId) {
    if (m.scope !== 'staff') throw bad('Clients do not have a role');
    await checkRole(db, a, i.roleId);
  }
  await checkProjects(db, i.projectIds);
  await db.query(
    'update memberships set role_id = coalesce($2, role_id), project_ids = case when $3 then $4::uuid[] else project_ids end, status = coalesce($5, status) where id = $1',
    [id, i.roleId ?? null, i.projectIds !== undefined, i.projectIds ?? null, i.status ?? null],
  );
  await audit(
    db,
    a,
    'Changed access',
    'users',
    { id: m.user_id },
    { before: { role: m.role_id, projects: m.project_ids, status: m.status }, after: i },
  );
}
export const listRoles = async (db: Db, a: Actor) => {
  requirePermission(a, 'admin', 'view');
  return all(
    db,
    `select r.id, r.name, r.approve_limit as "approveLimit", r.offline, r.status, (select count(*) from memberships m where m.role_id = r.id and m.status = 'Active') as people, coalesce((select jsonb_object_agg(module, actions) from role_permissions p where p.role_id = r.id), '{}') as permissions from roles r order by r.approve_limit desc, r.name`,
  );
};
export type RoleInput = {
  name: string;
  approveLimit: number;
  offline: boolean;
  permissions: Record<string, string[]>;
  status?: 'Active' | 'Inactive';
};
export async function saveRole(db: Db, a: Actor, id: string | undefined, i: RoleInput) {
  requirePermission(a, 'admin', 'approve');
  if (i.approveLimit > a.approveLimit) throw denied('The limit is higher than your own');
  if (id && id === a.roleId) throw conflict('You cannot change your own role', 'own_access');
  for (const [m, x] of Object.entries(i.permissions)) {
    if (!(m in modules)) throw bad(`${m} is not a module`, { permissions: m });
    for (const y of x) {
      if (!(actions as readonly string[]).includes(y)) throw bad(`${y} is not an action`, { permissions: y });
      if (!a.permissions.get(m)?.has(y)) throw denied(`You cannot give more access than you have (${m}: ${y})`);
    }
    if (x.length && !x.includes('view')) throw bad(`${m} needs view as well`, { permissions: m });
  }
  if (id) {
    if (!isId(id) || !(await one(db, 'select 1 from roles where id = $1 for update', [id]))) throw missing('Role');
    await checkRole(db, a, id);
    if (
      i.status === 'Inactive' &&
      (await one(db, `select count(*) as n from memberships where role_id = $1 and status = 'Active'`, [id]))!.n
    )
      throw conflict('People still have this role', 'in_use');
    await db.query('update roles set name = $2, approve_limit = $3, offline = $4, status = coalesce($5, status) where id = $1', [
      id,
      i.name,
      i.approveLimit,
      i.offline,
      i.status ?? null,
    ]);
    await db.query('delete from role_permissions where role_id = $1', [id]);
  } else
    id = (await one(db, 'insert into roles (tenant_id, name, approve_limit, offline) values ($1,$2,$3,$4) returning id', [
      a.tenantId,
      i.name,
      i.approveLimit,
      i.offline,
    ]))!.id as string;
  for (const [m, x] of Object.entries(i.permissions))
    if (x.length) await db.query('insert into role_permissions (role_id, module, actions) values ($1,$2,$3)', [id, m, [...new Set(x)]]);
  await audit(db, a, 'Saved role', 'roles', { id }, { label: i.name, after: i });
  return { id };
}
export async function saveSteps(db: Db, a: Actor, workflowId: string, steps: { roleId: string; above: number; hours: number }[]) {
  requirePermission(a, 'admin', 'approve');
  if (!isId(workflowId) || !(await one(db, 'select 1 from workflows where id = $1 for update', [workflowId]))) throw missing('Workflow');
  if (!steps.some((s) => s.above === 0))
    throw bad('At least one step must start from 0, so that every request has an approver', { steps: 'No step from 0' });
  for (const s of steps)
    if (!isId(s.roleId) || !(await one(db, `select 1 from roles where id = $1 and status = 'Active'`, [s.roleId])))
      throw bad('Choose a role for each step', { steps: 'Role not found' });
  await db.query('delete from workflow_steps where workflow_id = $1', [workflowId]);
  for (const [i, s] of steps.entries())
    await db.query('insert into workflow_steps (tenant_id, workflow_id, position, role_id, above, hours) values ($1,$2,$3,$4,$5,$6)', [
      a.tenantId,
      workflowId,
      i + 1,
      s.roleId,
      s.above,
      s.hours,
    ]);
  await audit(db, a, 'Changed approval steps', 'workflows', { id: workflowId }, { after: { steps } });
}
export const listSteps = (db: Db, a: Actor, id: string) => {
  requirePermission(a, 'admin', 'view');
  if (!isId(id)) throw missing('Workflow');
  return all(
    db,
    'select s.position, s.role_id as "roleId", r.name as role, s.above, s.hours from workflow_steps s join roles r on r.id = s.role_id where s.workflow_id = $1 order by s.position',
    [id],
  );
};
