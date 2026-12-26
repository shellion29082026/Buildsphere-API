import { all, one, type Actor, type Db } from '../db.js';
import { conflict, denied } from '../errors.js';
import { audit, type Row } from '../engine.js';

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const setting = async <T>(db: Db, tenantId: string, key: string, fallback: T): Promise<T> =>
  ((await one(db, 'select value from tenant_settings where tenant_id = $1 and key = $2', [tenantId, key]))?.value as T) ?? fallback;
export type TaxSettings = { gst: number; tds: number };
export const taxes = (db: Db, t: string) => setting<TaxSettings>(db, t, 'tax', { gst: 18, tds: 2 });

/** Ledger accounts used for automatic postings. A company can choose others in the "postingAccounts" setting. */
const defaults = {
  bank: '1001',
  receivable: '1010',
  advances: '1030',
  inputTax: '1050',
  payable: '2001',
  retention: '2010',
  taxPayable: '2030',
  revenue: '4001',
  materials: '5001',
  subcontract: '5020',
};
export type Post = { account: keyof typeof defaults | { id: string }; debit?: number; credit?: number };
export async function post(
  db: Db,
  a: Actor,
  source: { type: string; id: string },
  date: string,
  narration: string,
  projectId: string | null,
  lines: Post[],
  reversalOf?: string,
) {
  const t = a.tenantId!;
  const codes = { ...defaults, ...(await setting<Partial<typeof defaults>>(db, t, 'postingAccounts', {})) };
  const entry = await one(
    db,
    'insert into journal_entries (tenant_id, entry_date, narration, source_type, source_id, reversal_of, posted_by) values ($1,$2,$3,$4,$5,$6,$7) returning id',
    [t, date, narration, source.type, source.id, reversalOf ?? null, a.userId ?? null],
  );
  for (const l of lines) {
    const debit = round2(l.debit ?? 0),
      credit = round2(l.credit ?? 0);
    if (!debit && !credit) continue;
    let id: string;
    if (typeof l.account === 'object') id = l.account.id;
    else {
      const acc = await one(db, 'select id from accounts where tenant_id = $1 and code = $2', [t, codes[l.account]]);
      if (!acc) throw conflict(`Account ${codes[l.account]} is missing from the chart of accounts`, 'account_missing');
      id = acc.id;
    }
    await db.query('insert into journal_lines (tenant_id, entry_id, account_id, project_id, debit, credit) values ($1,$2,$3,$4,$5,$6)', [
      t,
      entry!.id,
      id,
      projectId,
      debit,
      credit,
    ]);
  }
  return entry!.id as string;
}
export async function addCost(
  db: Db,
  a: Actor,
  kind: 'committed' | 'actual',
  projectId: string | null,
  code: string | null,
  amount: number,
  source: { type: string; id: string; label: string },
) {
  if (!projectId || !code || !amount) return;
  const c = await one(db, 'select id from cost_codes where tenant_id = $1 and project_id = $2 and code = $3', [
    a.tenantId,
    projectId,
    code,
  ]);
  if (!c) return;
  await db.query(
    'insert into cost_entries (tenant_id, cost_code_id, kind, amount, source_type, source_id, source_label, user_id) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [a.tenantId, c.id, kind, round2(amount), source.type, source.id, source.label, a.userId ?? null],
  );
}
export async function notify(db: Db, a: Actor, userIds: string[], title: string, detail: string, resource: string, id: string) {
  for (const u of new Set(userIds))
    if (u !== a.userId)
      await db.query('insert into notifications (user_id, tenant_id, title, detail, resource, record_id) values ($1,$2,$3,$4,$5,$6)', [
        u,
        a.tenantId,
        title,
        detail,
        resource,
        id,
      ]);
}

const workflowFor: Record<string, string> = {
  requisitions: 'Purchase requisition',
  raBills: 'RA bill',
  budgetRevisions: 'Budget revision',
  vouchers: 'Payment voucher',
};
export const amountOf = (key: string, r: Row): number =>
  key === 'raBills'
    ? r.net
    : key === 'budgetRevisions'
      ? Math.abs(r.to - r.from)
      : key === 'changes'
        ? Math.abs(r.cost)
        : key === 'moves'
          ? 0
          : (r.amount ?? r.value ?? 0);
type StepRow = { position: number; role_id: string; role: string; above: number };
export async function pendingStep(
  db: Db,
  tenantId: string,
  key: string,
  row: Row,
): Promise<{ step?: StepRow; last: boolean; defined: boolean }> {
  const name = workflowFor[key];
  if (!name || (key === 'vouchers' && row.kind !== 'Payment')) return { last: true, defined: false };
  const steps = await all<StepRow>(
    db,
    `select s.position, s.role_id, r.name as role, s.above from workflow_steps s join workflows w on w.id = s.workflow_id join roles r on r.id = s.role_id where w.tenant_id = $1 and w.applies = $2 and w.status = 'Active' and s.above <= $3 order by s.position`,
    [tenantId, name, amountOf(key, row)],
  );
  const done = await all<{ step: number }>(
    db,
    `select step from approval_decisions where resource = $1 and record_id = $2 and decision = 'Approved' and id > coalesce((select max(id) from approval_decisions where resource = $1 and record_id = $2 and decision = 'Returned'), 0)`,
    [key, row.id],
  );
  const open = steps.filter((s) => !done.some((d) => d.step === s.position));
  return { step: open[0], last: open.length <= 1, defined: steps.length > 0 };
}
/** Records one approval. Returns true when no further approval is needed. */
export async function approve(db: Db, a: Actor, key: string, row: Row, note: string): Promise<boolean> {
  const creator = (
    await one(
      db,
      `select created_by from ${key === 'raBills' ? 'ra_bills' : key === 'budgetRevisions' ? 'budget_revisions' : key === 'moves' ? 'stock_moves' : key === 'changes' ? 'change_requests' : key === 'grns' ? 'goods_receipts' : key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())} where id = $1`,
      [row.id],
    )
  )?.created_by;
  if (creator && creator === a.userId && !(await setting(db, a.tenantId!, 'allowSelfApproval', false)))
    throw conflict('You created this, so someone else must approve it', 'own_request');
  const { step, last, defined } = await pendingStep(db, a.tenantId!, key, row);
  if (step) {
    if (step.role_id !== a.roleId) throw denied(`This is waiting for the ${step.role.toLowerCase()}`);
  } else if (!defined && amountOf(key, row) > a.approveLimit) throw denied('This amount is above your approval limit');
  await db.query(
    `insert into approval_decisions (tenant_id, resource, record_id, step, role_id, user_id, decision, note) values ($1,$2,$3,$4,$5,$6,'Approved',$7)`,
    [a.tenantId, key, row.id, step?.position ?? 0, a.roleId, a.userId, note || null],
  );
  if (!last) {
    const next = await pendingStep(db, a.tenantId!, key, row);
    if (next.step) await notifyRole(db, a, next.step.role_id, key, row);
  }
  return last;
}
export const returned = async (db: Db, a: Actor, key: string, row: Row, note: string) => {
  await db.query(
    `insert into approval_decisions (tenant_id, resource, record_id, step, role_id, user_id, decision, note) values ($1,$2,$3,0,$4,$5,'Returned',$6)`,
    [a.tenantId, key, row.id, a.roleId, a.userId, note],
  );
};
export async function notifyRole(db: Db, a: Actor, roleId: string, key: string, row: Row) {
  const people = await all<{ user_id: string }>(
    db,
    `select user_id from memberships where tenant_id = $1 and role_id = $2 and status = 'Active' and scope = 'staff'`,
    [a.tenantId, roleId],
  );
  await notify(
    db,
    a,
    people.map((p) => p.user_id),
    `${row.no ?? row.title ?? 'A request'} needs your approval`,
    String(row.reason ?? row.contractor ?? row.party ?? ''),
    key,
    row.id,
  );
}
export async function askApproval(db: Db, a: Actor, key: string, row: Row) {
  const p = await pendingStep(db, a.tenantId!, key, row);
  if (p.step) await notifyRole(db, a, p.step.role_id, key, row);
}
export { audit };
