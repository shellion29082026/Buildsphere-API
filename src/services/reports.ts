import { requirePermission } from '../access.js';
import { all, one, type Actor, type Db } from '../db.js';
import { read } from '../engine.js';
import { amountOf, pendingStep } from './shared.js';

const balances = (db: Db, a: Actor, from: string | null, to: string) =>
  all(
    db,
    `select c.code, c.name, c.account_group as "group", c.type, coalesce(sum(l.debit - l.credit) filter (where e.entry_date <= $3 and ($2::date is null or e.entry_date >= $2 or e.source_type = 'opening')), 0) as balance from accounts c left join journal_lines l on l.account_id = c.id left join journal_entries e on e.id = l.entry_id where c.tenant_id = $1 group by c.id order by c.code`,
    [a.tenantId, from, to],
  );
export async function accountsReport(db: Db, a: Actor, name: string, from: string | null, to: string) {
  requirePermission(a, 'accounting', 'view');
  const b = await balances(db, a, name === 'profit-and-loss' ? from : null, to);
  const pick = (t: string) => b.filter((x) => x.type === t && x.balance !== 0),
    total = (l: any[]) => Math.round(l.reduce((n, x) => n + x.balance, 0) * 100) / 100;
  const flip = (l: any[]) => l.map((x) => ({ ...x, balance: -x.balance || 0 }));
  const income = pick('Income'),
    expense = pick('Expense');
  const profit = -total(income) - total(expense);
  if (name === 'trial-balance') {
    const rows = b.map((x) => ({
      code: x.code,
      name: x.name,
      group: x.group,
      debit: Math.max(0, x.balance),
      credit: Math.max(0, -x.balance),
    }));
    const s = (k: 'debit' | 'credit') => Math.round(rows.reduce((n, r) => n + r[k], 0) * 100) / 100;
    return { to, rows, debit: s('debit'), credit: s('credit'), balanced: s('debit') === s('credit') };
  }
  if (name === 'profit-and-loss')
    return { from, to, income: flip(income), expense, totalIncome: -total(income), totalExpense: total(expense), profit };
  const assets = pick('Asset'),
    liabilities = pick('Liability'),
    equity = pick('Equity');
  const right = Math.round((-total(liabilities) - total(equity) + profit) * 100) / 100;
  return {
    to,
    assets,
    liabilities: flip(liabilities),
    equity: flip(equity),
    profit,
    totalAssets: total(assets),
    totalLiabilitiesAndEquity: right,
    balanced: total(assets) === right,
  };
}
/** Every movement of bank and cash, grouped by the other side of the entry, so it always agrees with the ledger. */
export async function cashFlow(db: Db, a: Actor, from: string, to: string) {
  requirePermission(a, 'accounting', 'view');
  const cash = `(select id from accounts where tenant_id = $1 and account_group = 'Current assets' and (code in ('1001', '1002') or name ilike 'bank%' or name ilike 'cash%'))`;
  const opening = (await one(
    db,
    `select coalesce(sum(l.debit - l.credit), 0) as n from journal_lines l join journal_entries e on e.id = l.entry_id where l.account_id in ${cash} and (e.entry_date < $2 or e.source_type = 'opening')`,
    [a.tenantId, from],
  ))!.n as number;
  const rows = await all(
    db,
    `select c.code, c.name, case when c.account_group = 'Fixed assets' then 'Investments' when c.type = 'Equity' or c.account_group = 'Long-term liabilities' then 'Financing' else 'Operations' end as part, sum(l.credit - l.debit) as amount from journal_entries e join journal_lines l on l.entry_id = e.id join accounts c on c.id = l.account_id where e.tenant_id = $1 and e.entry_date between $2 and $3 and e.source_type <> 'opening' and l.account_id not in ${cash} and exists (select 1 from journal_lines k where k.entry_id = e.id and k.account_id in ${cash}) group by c.id having sum(l.credit - l.debit) <> 0 order by c.code`,
    [a.tenantId, from, to],
  );
  const change = Math.round(rows.reduce((n, r) => n + r.amount, 0) * 100) / 100;
  return { from, to, opening, rows, change, closing: Math.round((opening + change) * 100) / 100 };
}
export async function costVariance(db: Db, a: Actor, projectId: string) {
  requirePermission(a, 'budget', 'view');
  const p = await read(db, a, 'projects', projectId);
  const rows = await all(
    db,
    `select c.id, c.code, c.name, c.budget, c.forecast, coalesce(sum(e.amount) filter (where e.kind = 'committed'), 0) as committed, coalesce(sum(e.amount) filter (where e.kind = 'actual'), 0) as actual, c.forecast - c.budget as variance from cost_codes c left join cost_entries e on e.cost_code_id = c.id where c.project_id = $1 group by c.id order by c.code`,
    [projectId],
  );
  const sum = (k: string) => Math.round(rows.reduce((n, r) => n + r[k], 0) * 100) / 100;
  return {
    project: p.name,
    rows,
    total: {
      budget: sum('budget'),
      committed: sum('committed'),
      actual: sum('actual'),
      forecast: sum('forecast'),
      variance: sum('variance'),
    },
  };
}
/** Everything waiting for this person, using their role and the approval steps of the company. */
export async function approvals(db: Db, a: Actor) {
  const out = [];
  for (const key of [
    'requisitions',
    'raBills',
    'budgetRevisions',
    'vouchers',
    'changes',
    'amendments',
    'dailyReports',
    'attendanceFixes',
    'moves',
    'leaves',
    'overtime',
  ]) {
    const mod = {
      requisitions: 'requisitions',
      raBills: 'raBills',
      budgetRevisions: 'budget',
      vouchers: 'payments',
      changes: 'projects',
      amendments: 'contractors',
      dailyReports: 'dailyReports',
      attendanceFixes: 'attendance',
      moves: 'inventory',
      leaves: 'workforce',
      overtime: 'workforce',
    }[key]!;
    if (!a.permissions.get(mod)?.has('approve') || !a.permissions.get(key === 'vouchers' ? 'finance' : mod)?.has('view')) continue;
    const { list } = await import('../engine.js');
    const rows = (await list(db, a, key, { filters: { status: 'Waiting' }, limit: 200 })).data;
    for (const r of rows as any[]) {
      const s = await pendingStep(db, a.tenantId!, key, r);
      if (s.step && s.step.role_id !== a.roleId) continue;
      if (!s.defined && amountOf(key, r) > a.approveLimit) continue;
      out.push({
        resource: key,
        id: r.id,
        title: [r.no, r.material ?? r.contractor ?? r.party ?? r.title ?? r.site ?? r.worker ?? r.who].filter(Boolean).join(', '),
        detail: r.reason ?? r.note ?? r.work ?? null,
        project: r.project ?? null,
        amount: amountOf(key, r),
        raised: r.createdAt,
        steps: r.steps,
      });
    }
  }
  return out.sort((x, y) => +new Date(x.raised) - +new Date(y.raised));
}
export async function dashboard(db: Db, a: Actor) {
  const v = (m: string) => a.permissions.get(m)?.has('view');
  const out: Record<string, unknown> = {};
  if (v('projects')) {
    const seeMoney = v('budget');
    out.projects = await all(
      db,
      `select id, name, done, planned, status, finish${seeMoney ? ', budget, forecast' : ''} from projects where status <> 'Closed' order by name`,
    );
    out.workersToday = (await one(
      db,
      `select count(*) filter (where mark <> 'A') as n from attendance where work_date = (now() at time zone app.time_zone())::date`,
    ))!.n;
  }
  if (v('finance'))
    out.money = await one(
      db,
      `select (select coalesce(sum(amount - received), 0) from client_invoices) as receivable, (select coalesce(sum(amount - received), 0) from client_invoices where due < current_date) as "receivableOverdue", (select coalesce(sum(amount - paid), 0) from bills) as payable, (select coalesce(sum(amount - paid), 0) from bills where due < current_date) as "payableOverdue"`,
    );
  if (v('inventory')) out.lowStock = (await one(db, 'select count(*) as n from stock_balances where on_hand - reserved < reorder'))!.n;
  if (v('ai')) out.newAlerts = (await one(db, `select count(*) as n from alerts where status = 'New'`))!.n;
  out.approvals = (await approvals(db, a)).length;
  return out;
}
