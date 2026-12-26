import { allowed, requirePermission } from '../access.js';
import { all, asCompany, one, type Actor, type Db } from '../db.js';
import { bad, conflict, denied } from '../errors.js';
import { hooks, isId, read, setStatus, type Row } from '../engine.js';
import type { Step } from '../registry/types.js';
import { addCost, approve, askApproval, post, returned, round2, setting, taxes, today } from './shared.js';

const isBack = (s: Step) => s.to === 'Returned' || s.to === 'Rejected';
/** The usual approval: one or more steps, never by the person who created it. */
const approval =
  (key: string, then?: (db: Db, a: Actor, row: Row, note: string) => Promise<void>) =>
  async (db: Db, a: Actor, row: Row, s: Step, input: Row): Promise<string | void> => {
    if (a.scope !== 'staff') return;
    if (row.status === 'Waiting' && isBack(s)) return returned(db, a, key, row, input.reason);
    if (row.status === 'Waiting') {
      if (!(await approve(db, a, key, row, input.reason))) return 'Waiting';
      await then?.(db, a, row, input.reason);
    }
    if (s.to === 'Waiting') await askApproval(db, a, key, row);
  };
for (const k of [
  'boqs',
  'estimates',
  'attendanceFixes',
  'overtime',
  'leaves',
  'advances',
  'payrolls',
  'changes',
  'amendments',
  'dailyReports',
  'counts',
  'permits',
  'budgetRevisions',
  'quotes',
])
  hooks[k] = { onStep: approval(k) };

// Requests and budget ---------------------------------------------------------
export async function requisitionChecks(db: Db, a: Actor, row: Row) {
  const stock = (await one(db, 'select coalesce(sum(on_hand - reserved), 0) as free from stock_balances where material_id = $1', [
    row.materialId,
  ]))!.free as number;
  const cost = await one(
    db,
    `select c.budget, coalesce((select sum(amount) from cost_entries e where e.cost_code_id = c.id and e.kind = 'committed'), 0) as committed from cost_codes c where c.tenant_id = $1 and c.project_id = $2 and c.code = $3`,
    [a.tenantId, row.projectId, row.code],
  );
  const left = cost ? round2(cost.budget - cost.committed) : null;
  return {
    stock: { available: stock, stillToBuy: Math.max(0, row.qty - stock) },
    budget: cost ? { budget: cost.budget, committed: cost.committed, left, fits: left! >= row.amount } : null,
  };
}
const enforceBudget = async (db: Db, a: Actor, row: Row) => {
  if ((await setting(db, a.tenantId!, 'budgetCheck', 'warn')) !== 'block') return;
  const c = await requisitionChecks(db, a, row);
  if (c.budget && !c.budget.fits) throw conflict('This is more than the budget left for the cost code', 'over_budget');
};
hooks.requisitions = {
  beforeCreate: async (_db, _a, v) => {
    if (v.qty <= 0) throw bad('Quantity must be above 0', { qty: 'Quantity must be above 0' });
  },
  afterCreate: async (db, a, row) => {
    await enforceBudget(db, a, row);
    await askApproval(db, a, 'requisitions', row);
  },
  onStep: async (db, a, row, s, i) => {
    if (s.to === 'Ordered') throw conflict('This becomes ordered when a purchase order is created from it', 'use_other_endpoint');
    return approval('requisitions', enforceBudget)(db, a, row, s, i);
  },
};
hooks.budgetRevisions = {
  onStep: approval('budgetRevisions', async (db, _a, row) => {
    await db.query('update projects set budget = $2, version = version + 1, updated_at = now() where id = $1', [row.projectId, row.to]);
  }),
};
hooks.boqs = {
  onStep: approval('boqs', async (db, _a, row) => {
    await db.query(`update boqs set status = 'Replaced' where project_id = $1 and status = 'Approved' and id <> $2`, [
      row.projectId,
      row.id,
    ]);
  }),
};
hooks.costs = { beforeCreate: async (_db, a) => requirePermission(a, 'budget', 'approve') };

// Buying ------------------------------------------------------------------------
hooks.rfqs = {
  onStep: async (db, _a, row, s) => {
    if (s.to === 'Closed') await db.query(`update quotations set status = 'Rejected' where rfq_id = $1 and status = 'Received'`, [row.id]);
  },
};
hooks.quotations = {
  beforeCreate: async (db, a, v) => {
    if (a.scope !== 'supplier') throw denied('Suppliers send quotations from their own portal');
    if ((await one(db, 'select status from partners where id = $1', [a.partnerId]))?.status !== 'Verified')
      throw conflict('Your business must be verified before you can quote', 'not_verified');
    const r = await one(db, 'select status, qty, closes from rfqs where id = $1', [v.rfq_id]);
    if (r?.status !== 'Open' || r.closes < today()) throw conflict('This request is closed', 'closed');
    if (v.rate <= 0) throw bad('Rate must be above 0', { rate: 'Rate must be above 0' });
    if (v.valid < today()) throw bad('The quotation must be valid from today onwards', { valid: 'Choose today or later' });
    v.qty = r.qty;
  },
  onStep: async (_db, a, _row, s) => {
    if (a.scope === 'supplier') throw denied();
    if (s.to === 'Selected') throw conflict('Create the purchase order from the quotation instead', 'use_other_endpoint');
  },
};
const orderPrices = async (db: Db, a: Actor, amount: number) => round2(amount / (1 + (await taxes(db, a.tenantId!)).gst / 100));
hooks.orders = {
  beforeCreate: async (db, a, v, input) => {
    if (v.qty <= 0) throw bad('Quantity must be above 0', { qty: 'Quantity must be above 0' });
    v.received = 0;
    if (input.requisitionId) {
      const r = isId(input.requisitionId)
        ? await one(db, 'select id, status, qty, amount, project_id, code from requisitions where id = $1 for update', [
            input.requisitionId,
          ])
        : undefined;
      if (!r) throw bad('This requisition was not found', { requisitionId: 'Not found' });
      if (r.status !== 'Approved') throw conflict('The requisition must be approved first', 'not_approved');
      v.project_id ??= r.project_id;
      v.cost_code ??= r.code;
    } else {
      if (!String(input.exceptionReason ?? '').trim())
        throw bad('Link an approved requisition, or give a reason for ordering without one', { requisitionId: 'Needed' });
      requirePermission(a, 'procurement', 'approve');
      if (v.amount > a.approveLimit) throw denied('This amount is above your approval limit');
    }
  },
  afterCreate: async (db, a, row, input) => {
    if (input.requisitionId) await setStatus(db, a, 'requisitions', input.requisitionId, 'Ordered');
    else
      await db.query(
        'insert into audit_log (tenant_id, user_id, user_name, scope, action, resource, record_id, record_label, note) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          a.tenantId,
          a.userId,
          a.name,
          a.scope,
          'Ordered without a requisition',
          'orders',
          row.id,
          row.no,
          String(input.exceptionReason).slice(0, 2000),
        ],
      );
    await addCost(db, a, 'committed', row.projectId, row.code, await orderPrices(db, a, row.amount), {
      type: 'orders',
      id: row.id,
      label: row.no,
    });
  },
  onStep: async (_db, a, _row, s) => {
    const buyerStep = s.to === 'Received';
    if (
      a.scope === 'supplier'
        ? buyerStep
        : !buyerStep && s.to !== 'Accepted' && s.to !== 'Dispatched' && s.to !== 'Delivered' && s.to !== 'Declined'
    )
      throw denied();
    if (buyerStep && _row.status === 'Delivered') throw conflict('Record a goods receipt instead', 'use_other_endpoint');
  },
};
hooks.dispatches = {
  onStep: async (_db, a, _row, s) => {
    if (a.scope === 'supplier' && s.to === 'Accepted') throw denied('The buyer accepts the delivery');
  },
};
hooks.disputes = {
  beforeCreate: async (_db, _a, v) => {
    v.status = 'Open';
  },
  onStep: async (_db, a, row, s) => {
    if (row.status === 'Escalated' && a.scope !== 'platform') throw denied('The platform team decides escalated cases');
    if (a.scope === 'supplier' && s.to === 'Closed') throw denied('The buyer closes the case');
    if (a.scope === 'platform' && row.status !== 'Escalated') throw denied();
  },
};
hooks.grns = {
  noCreate: 'Use POST /goods-receipts so stock and the order are updated together',
  noEdit: 'Goods receipts cannot be changed. Record a return instead.',
};

/** Order, receipt and invoice side by side, with the amount that can be paid. */
export async function matchInvoice(db: Db, a: Actor, id: string) {
  const inv = await read(db, a, 'supplierInvoices', id);
  const po = await one(
    db,
    'select id, number as no, qty, unit, amount, received, project_id, cost_code from purchase_orders where id = $1',
    [inv.orderId],
  );
  const accepted = (await one(
    db,
    inv.grnId
      ? 'select coalesce(sum(accepted), 0) as n from goods_receipts where id = $1'
      : 'select coalesce(sum(accepted), 0) as n from goods_receipts where order_id = $1',
    [inv.grnId ?? inv.orderId],
  ))!.n as number;
  const billed = (await one(
    db,
    `select coalesce(sum(qty), 0) as n from supplier_invoices where order_id = $1 and id <> $2 and status in ('Approved', 'Paid', 'Overdue')`,
    [inv.orderId, id],
  ))!.n as number;
  const acceptedAll = (await one(db, 'select coalesce(sum(accepted), 0) as n from goods_receipts where order_id = $1', [inv.orderId]))!
    .n as number;
  const payableQty = Math.max(0, Math.min(inv.qty, accepted, acceptedAll - billed));
  const orderRate = po!.amount / po!.qty,
    invoiceRate = inv.amount / inv.qty;
  const rate = Math.min(orderRate, invoiceRate);
  return {
    invoice: { no: inv.no, qty: inv.qty, amount: inv.amount },
    order: { id: po!.id, no: po!.no, qty: po!.qty, unit: po!.unit, amount: po!.amount },
    receipt: { accepted, alreadyBilled: billed },
    payable: {
      qty: payableQty,
      amount: round2(payableQty === inv.qty && invoiceRate <= orderRate + 0.005 ? inv.amount : rate * payableQty),
    },
    checks: { quantity: inv.qty <= payableQty, rate: invoiceRate <= orderRate + 0.005 },
    projectId: po!.project_id as string | null,
  };
}
hooks.supplierInvoices = {
  beforeCreate: async (db, a, v) => {
    const o = await one(db, 'select supplier_id, status from purchase_orders where id = $1', [v.order_id]);
    if (o.supplier_id !== v.supplier_id) throw bad('This order belongs to another supplier', { order: 'Wrong supplier' });
    if (v.qty <= 0 || v.amount <= 0) throw bad('Quantity and amount must be above 0');
    if (a.scope === 'supplier' && ['New', 'Accepted', 'Declined', 'Dispatched'].includes(o.status))
      throw conflict('You can bill an order after it is delivered', 'not_delivered');
    v.status = 'Waiting';
  },
  afterCreate: async (db, a, row) => {
    const t = (await one(db, 'select tenant_id from supplier_invoices where id = $1', [row.id])).tenant_id;
    await asCompany(db, a, t, async (c) => {
      const m = await matchInvoice(db, c, row.id);
      if (!m.checks.quantity || !m.checks.rate) await setStatus(db, c, 'supplierInvoices', row.id, 'Mismatch');
    });
  },
  onStep: async (db, a, row, s, input) => {
    if (a.scope !== 'staff') throw denied();
    if (s.to === 'Approved') {
      const m = await matchInvoice(db, a, row.id);
      if (!m.payable.amount)
        throw conflict('Nothing has been received that is not already billed. Record the goods receipt first.', 'nothing_to_pay');
      if (!m.checks.quantity && row.status === 'Waiting') throw conflict('The billed quantity is above the received quantity', 'mismatch');
      await approve(db, a, 'supplierInvoices', { ...row, amount: m.payable.amount }, input.reason);
      await db.query('update supplier_invoices set billed_amount = amount, amount = $2, qty = $3 where id = $1', [
        row.id,
        m.payable.amount,
        m.payable.qty,
      ]);
      const net = await orderPrices(db, a, m.payable.amount);
      await post(db, a, { type: 'supplierInvoices', id: row.id }, today(), `${row.supplier}, invoice ${row.no}`, m.projectId, [
        { account: 'materials', debit: net },
        { account: 'inputTax', debit: round2(m.payable.amount - net) },
        { account: 'payable', credit: m.payable.amount },
      ]);
    }
    if (s.to === 'Paid') {
      requirePermission(a, 'payments', 'approve');
      await post(db, a, { type: 'supplierInvoices:paid', id: row.id }, today(), `Paid ${row.supplier}, invoice ${row.no}`, null, [
        { account: 'payable', debit: row.amount },
        { account: 'bank', credit: row.amount },
      ]);
    }
  },
};
hooks.listings = {
  beforeCreate: async (_db, a, v) => {
    if (a.scope === 'supplier') v.status = 'Waiting';
  },
  onStep: async (_db, a, row, s) => {
    if (a.scope === 'supplier' && row.status === 'Waiting') throw denied('The platform team checks new products');
    void s;
  },
};

// Stock ---------------------------------------------------------------------------
const ledger = (db: Db, a: Actor, material: string, store: string, qty: number, id: string, leg = 'main') =>
  db.query(
    'insert into stock_ledger (tenant_id, material_id, store_id, qty, source_type, source_id, leg, user_id) values ($1,$2,$3,$4,$5,$6,$7,$8)',
    [a.tenantId, material, store, qty, 'moves', id, leg, a.userId ?? null],
  );
hooks.moves = {
  noEdit: 'Stock movements cannot be changed. Record an adjustment instead.',
  beforeCreate: async (_db, a, v) => {
    if (!['Receipt', 'Issue', 'Transfer', 'Return', 'Adjustment', 'Damage'].includes(v.kind))
      throw bad('Choose a movement type', { kind: 'Receipt, Issue, Transfer, Return, Adjustment or Damage' });
    if (v.kind !== 'Adjustment' ? !(v.qty > 0) : !v.qty) throw bad('Quantity must be above 0', { qty: 'Quantity must be above 0' });
    if (v.kind === 'Transfer' && (!v.to_store_id || v.to_store_id === v.store_id))
      throw bad('Choose a different store to send to', { toStore: 'Choose a different store' });
    v.status = v.kind === 'Transfer' ? 'In transit' : ['Adjustment', 'Damage'].includes(v.kind) ? 'Waiting' : 'Posted';
    if (!v.by_person) v.by_person = a.name;
  },
  afterCreate: async (db, a, row) => {
    const sign = { Receipt: 1, Return: 1, Issue: -1, Transfer: -1 }[row.kind as string];
    if (sign) await ledger(db, a, row.materialId, row.storeId, sign * row.qty, row.id);
  },
  onStep: async (db, a, row, s, input) => {
    if (isBack(s)) return returned(db, a, 'moves', row, input.reason);
    if (s.to !== 'Posted') return;
    if (row.status === 'In transit') return void (await ledger(db, a, row.materialId, row.toStoreId, row.qty, row.id, 'arrival'));
    if (!(await approve(db, a, 'moves', row, input.reason))) return 'Waiting';
    await ledger(db, a, row.materialId, row.storeId, row.kind === 'Damage' ? -row.qty : row.qty, row.id);
  },
};

// Contractors -------------------------------------------------------------------------
hooks.workOrders = {
  afterCreate: async (db, a, row) =>
    addCost(db, a, 'committed', row.projectId, row.code, row.value, { type: 'workOrders', id: row.id, label: row.no }),
};
hooks.measurements = {
  beforeCreate: async (db, a, v) => {
    const o = await one(db, 'select contractor_id, status from work_orders where id = $1', [v.order_id]);
    if (o.contractor_id !== v.contractor_id) throw bad('This work order belongs to another contractor', { order: 'Wrong contractor' });
    if (o.status !== 'In progress') throw conflict('This work order is not active', 'closed');
    if (!(v.claimed > 0)) throw bad('Measured quantity must be above 0', { claimed: 'Must be above 0' });
    v.accepted = 0;
    v.status = 'Waiting';
    v.by_person = 'Not checked';
    const item = v.order_item_id
      ? await one(db, 'select id from work_order_items where id = $1 and order_id = $2', [v.order_item_id, v.order_id])
      : await one(db, 'select id from work_order_items where order_id = $1 and item = $2', [v.order_id, v.item]);
    if (v.order_item_id && !item) throw bad('This item is not in the work order', { orderItem: 'Not in this work order' });
    v.order_item_id = item?.id ?? null;
    void a;
  },
  onStep: async (db, a, row, s, input) => {
    if (a.scope !== 'staff') throw denied();
    if (isBack(s)) return returned(db, a, 'measurements', row, input.reason);
    if (s.to === 'Approved') {
      const accepted = input.accepted === undefined ? row.claimed : Number(input.accepted);
      if (!(accepted >= 0) || accepted > row.claimed)
        throw bad(`Accepted quantity must be from 0 to ${row.claimed}`, { accepted: 'Out of range' });
      if (accepted < row.claimed && !input.reason) throw bad('Say why the accepted quantity is lower', { reason: 'Give a reason' });
      await approve(db, a, 'measurements', row, input.reason);
      await db.query('update measurements set accepted = $2, by_person = $3 where id = $1', [row.id, accepted, a.name]);
    }
  },
};
export async function createRaBill(db: Db, a: Actor, input: { orderId: string; measurementIds: string[]; recovery?: number }) {
  if (a.scope === 'staff') requirePermission(a, 'raBills', 'create');
  else if (a.scope !== 'contractor') throw denied();
  const o = await read(db, a, 'workOrders', input.orderId);
  const t = (await one(db, 'select tenant_id from work_orders where id = $1', [o.id])).tenant_id as string;
  if (a.scope !== 'staff' && input.recovery) throw denied('The builder sets the advance recovery');
  const id = await asCompany(db, a, t, async (c) => {
    const ms = await all(
      db,
      `select m.id, m.number, m.accepted, m.status, m.ra_bill_id, i.rate from measurements m left join work_order_items i on i.id = m.order_item_id where m.id = any($1::uuid[]) and m.order_id = $2 for update of m`,
      [input.measurementIds, o.id],
    );
    if (!ms.length || ms.length !== new Set(input.measurementIds).size)
      throw bad('Choose accepted measurements from this work order', { measurementIds: 'Not found in this work order' });
    for (const m of ms) {
      if (m.status !== 'Approved') throw conflict(`${m.number} is not accepted yet`, 'not_accepted');
      if (m.ra_bill_id) throw conflict(`${m.number} is already in a bill`, 'already_billed');
      if (m.rate === null) throw conflict(`${m.number} is not linked to a work order item, so it has no rate`, 'no_rate');
    }
    const work = round2(ms.reduce((n, m) => n + round2(m.accepted * m.rate), 0));
    if (!work) throw bad('The accepted quantity is 0');
    const tax = await taxes(db, t);
    const gst = round2((work * tax.gst) / 100),
      retention = round2((work * o.retention) / 100),
      tds = round2((work * tax.tds) / 100),
      recovery = round2(input.recovery ?? 0);
    if (recovery) {
      const left = (await one(
        db,
        `select coalesce(sum(held - released), 0) as n from retentions where order_id = $1 and kind = 'Advance recovery'`,
        [o.id],
      ))!.n;
      if (recovery < 0 || recovery > left) throw bad(`Advance recovery can be at most ${left}`, { recovery: 'Too high' });
    }
    const net = round2(work + gst - retention - tds - recovery);
    if (net <= 0) throw bad('The deductions are higher than the work done', { recovery: 'Too high' });
    const row = await one(
      db,
      `insert into ra_bills (tenant_id, number, order_id, contractor_id, doc_date, work, gst, retention, tds, recovery, net, status, created_by, updated_by) values ($1, app.next_number($1, 'raBills'), $2, $3, $4, $5, $6, $7, $8, $9, $10, 'Waiting', $11, $11) returning id`,
      [t, o.id, o.contractorId, today(), work, gst, retention, tds, recovery, net, a.userId],
    );
    await db.query('update measurements set ra_bill_id = $2 where id = any($1::uuid[])', [input.measurementIds, row.id]);
    await askApproval(db, c, 'raBills', await read(db, c, 'raBills', row.id));
    return row.id as string;
  });
  const row = await read(db, a, 'raBills', id);
  await db.query(
    `insert into audit_log (tenant_id, partner_id, user_id, user_name, scope, action, resource, record_id, record_label, request_id) values ($1,$2,$3,$4,$5,'Created','raBills',$6,$7,$8)`,
    [t, a.partnerId ?? null, a.userId, a.name, a.scope, id, row.no, a.requestId ?? null],
  );
  return row;
}
hooks.raBills = {
  noCreate: 'Send orderId and measurementIds to POST /ra-bills',
  noEdit: 'A bill is worked out from its measurements and cannot be edited',
  onStep: async (db, a, row, s, input) => {
    if (a.scope !== 'staff') throw denied();
    if (isBack(s)) {
      await returned(db, a, 'raBills', row, input.reason);
      return;
    }
    if (s.to === 'Approved') {
      if (!(await approve(db, a, 'raBills', row, input.reason))) return 'Waiting';
      const o = await one(db, 'select project_id, cost_code, finish from work_orders where id = $1', [row.orderId]);
      await post(db, a, { type: 'raBills', id: row.id }, today(), `${row.contractor}, RA bill ${row.no}`, o.project_id, [
        { account: 'subcontract', debit: row.work },
        { account: 'inputTax', debit: row.gst },
        { account: 'payable', credit: row.net },
        { account: 'retention', credit: row.retention },
        { account: 'taxPayable', credit: row.tds },
        { account: 'advances', credit: row.recovery },
      ]);
      await addCost(db, a, 'actual', o.project_id, o.cost_code, row.work, { type: 'raBills', id: row.id, label: row.no });
      const held = await db.query(
        `update retentions set held = held + $2, updated_at = now() where order_id = $1 and kind = 'Retention' and status = 'Held'`,
        [row.orderId, row.retention],
      );
      if (!held.rowCount && row.retention)
        await db.query(
          `insert into retentions (tenant_id, order_id, contractor_id, kind, held, released, due, status) values ($1,$2,$3,'Retention',$4,0,$5::date + 365,'Held')`,
          [a.tenantId, row.orderId, row.contractorId, row.retention, o.finish],
        );
      if (row.recovery)
        await db.query(`update retentions set released = released + $2 where order_id = $1 and kind = 'Advance recovery'`, [
          row.orderId,
          row.recovery,
        ]);
    }
    if (s.to === 'Paid') {
      requirePermission(a, 'payments', 'approve');
      await post(db, a, { type: 'raBills:paid', id: row.id }, today(), `Paid ${row.contractor}, RA bill ${row.no}`, null, [
        { account: 'payable', debit: row.net },
        { account: 'bank', credit: row.net },
      ]);
    }
  },
};
hooks.retentions = {
  noCreate: 'Retention is recorded when an RA bill is approved',
  onStep: async (db, a, row, s) => {
    if (s.to !== 'Released') return;
    requirePermission(a, 'payments', 'approve');
    if (row.kind !== 'Retention') throw conflict('Advances are recovered through RA bills', 'rule');
    const left = round2(row.held - row.released);
    if (left > 0)
      await post(db, a, { type: 'retentions', id: row.id }, today(), `Retention released to ${row.contractor}`, null, [
        { account: 'retention', debit: left },
        { account: 'bank', credit: left },
      ]);
    await db.query('update retentions set released = held where id = $1', [row.id]);
  },
};

// Money ----------------------------------------------------------------------------------
hooks.accounts = { beforeCreate: async (_db, a) => requirePermission(a, 'accounting', 'create') };
hooks.vouchers = {
  beforeCreate: async (_db, _a, v) => {
    if (!['Receipt', 'Payment', 'Contra', 'Journal', 'Expense', 'Debit note', 'Credit note'].includes(v.kind))
      throw bad('Choose a voucher type', { kind: 'Not a voucher type' });
    if (!(v.amount > 0)) throw bad('Amount must be above 0', { amount: 'Must be above 0' });
    if (v.debit_id === v.credit_id) throw bad('Choose two different accounts', { credit: 'Same as debit' });
    v.status = 'Draft';
  },
  onStep: async (db, a, row, s, input) => {
    if (s.to === 'Waiting') return askApproval(db, a, 'vouchers', row);
    if (isBack(s)) return returned(db, a, 'vouchers', row, input.reason);
    requirePermission(a, row.kind === 'Payment' ? 'payments' : 'finance', 'approve');
    if (s.to === 'Posted') {
      if (!(await approve(db, a, 'vouchers', row, input.reason))) return 'Waiting';
      await post(db, a, { type: 'vouchers', id: row.id }, row.date, `${row.no}, ${row.party}`, row.projectId, [
        { account: { id: row.debitId }, debit: row.amount },
        { account: { id: row.creditId }, credit: row.amount },
      ]);
    }
    if (s.to === 'Reversed') {
      const e = await one(db, `select id from journal_entries where source_type = 'vouchers' and source_id = $1 and reversal_of is null`, [
        row.id,
      ]);
      if (!e) throw conflict('This voucher has no posting to reverse', 'rule');
      await post(
        db,
        a,
        { type: 'vouchers', id: row.id },
        today(),
        `Reversal of ${row.no}: ${input.reason}`,
        row.projectId,
        [
          { account: { id: row.creditId }, debit: row.amount },
          { account: { id: row.debitId }, credit: row.amount },
        ],
        e.id,
      );
    }
  },
};
export async function receivePayment(db: Db, a: Actor, id: string, amount: number, date: string) {
  requirePermission(a, 'payments', 'create');
  const i = await read(db, a, 'clientInvoices', id, true);
  const left = round2(i.amount - i.received);
  if (i.status === 'Paid' || !(amount > 0) || amount > left)
    throw bad(`The payment must be from 0.01 to ${left}`, { amount: `At most ${left}` });
  const no = (await one(
    db,
    `insert into vouchers (tenant_id, number, kind, doc_date, party, debit_id, credit_id, amount, project_id, note, status, source_type, source_id, created_by, updated_by) select $1, app.next_number($1, 'vouchers'), 'Receipt', $2, $3, (select id from accounts where tenant_id = $1 and code = '1001'), (select id from accounts where tenant_id = $1 and code = '1010'), $4, $5, $6, 'Posted', 'payment', gen_random_uuid(), $7, $7 returning id, number`,
    [a.tenantId, date, i.client, amount, i.projectId, `Against ${i.no}`, a.userId],
  ))!;
  await post(db, a, { type: 'vouchers', id: no.id }, date, `${no.number}, ${i.client}, ${i.no}`, i.projectId, [
    { account: 'bank', debit: amount },
    { account: 'receivable', credit: amount },
  ]);
  await db.query(
    `update client_invoices set received = received + $2, status = case when received + $2 >= amount then 'Paid' else status end, version = version + 1, updated_at = now() where id = $1`,
    [id, amount],
  );
  return { voucher: no.number as string, left: round2(left - amount) };
}
hooks.clientInvoices = {
  beforeCreate: async (_db, _a, v) => {
    if (!(v.amount > 0)) throw bad('Amount must be above 0', { amount: 'Must be above 0' });
    v.received = 0;
    v.status = 'Due';
  },
  afterCreate: async (db, a, row) => {
    const net = await orderPrices(db, a, row.amount);
    await post(db, a, { type: 'clientInvoices', id: row.id }, row.date, `${row.client}, ${row.no}`, row.projectId, [
      { account: 'receivable', debit: row.amount },
      { account: 'revenue', credit: net },
      { account: 'taxPayable', credit: round2(row.amount - net) },
    ]);
  },
  onStep: async (db, a, row, s) => {
    if (s.to === 'Paid') {
      await receivePayment(db, a, row.id, round2(row.amount - row.received), today());
    }
  },
};
hooks.periods = {
  onStep: async (db, a, row, s) => {
    requirePermission(a, 'accounting', 'approve');
    if (s.to === 'Closed') {
      const n = (await one(db, `select count(*) as n from vouchers where doc_date between $1 and $2 and status in ('Draft', 'Waiting')`, [
        row.from,
        row.to,
      ]))!.n;
      if (n) throw conflict(`${n} vouchers in this period are not posted yet`, 'unposted');
      await db.query('update periods set by_person = $2 where id = $1', [row.id, a.name]);
    }
  },
};

// People, drawings, marketplace ----------------------------------------------------------------
hooks.attendanceFixes = {
  onStep: approval('attendanceFixes', async (db, a, row) => {
    const m = { Present: 'P', 'Half day': 'H', Absent: 'A' }[row.wants as string];
    if (!m) throw bad('The change must be to Present, Half day or Absent');
    await db.query(`select set_config('app.correction', 'yes', true)`);
    await db.query(
      `insert into attendance (tenant_id, worker_id, site_id, work_date, mark, recorded_by) select tenant_id, id, site_id, $2, $3, $4 from workers where id = $1 on conflict (worker_id, work_date) do update set mark = excluded.mark`,
      [row.workerId, row.date, m, a.userId],
    );
    await db.query(`select set_config('app.correction', '', true)`);
  }),
};
hooks.drawings = {
  onStep: async (db, a, row, s) => {
    if (a.scope === 'client' && !['Current', 'Returned'].includes(s.to)) throw denied();
    if (a.scope === 'client' && row.status !== 'Waiting') throw denied();
    if (s.to === 'Current') {
      const d = await one(db, 'select tenant_id, project_id from drawings where id = $1', [row.id]);
      await asCompany(db, a, d.tenant_id, async () => {
        await db.query(
          `update drawings set status = 'Superseded', updated_at = now() where project_id = $1 and number = $2 and id <> $3 and status = 'Current'`,
          [d.project_id, row.no, row.id],
        );
      });
    }
  },
};
hooks.verifications = {
  onStep: async (db, a, row, s) => {
    if (a.scope !== 'platform') throw denied();
    const p = (await one(db, 'select partner_id from verifications where id = $1', [row.id])).partner_id;
    if (s.to === 'Verified') await db.query(`update partners set status = 'Verified' where id = $1`, [p]);
    else if (row.status === 'Verified') await db.query(`update partners set status = 'New' where id = $1`, [p]);
  },
};
/** Steps to leave out of each record's list, because someone else takes them or they have their own address. */
const offers: Record<string, (a: Actor, row: Row, s: Step) => boolean> = {
  requisitions: (_a, _r, s) => s.to !== 'Ordered',
  quotations: (_a, _r, s) => s.to !== 'Selected',
  orders: (a, r, s) => (s.to === 'Received' ? a.scope !== 'supplier' && r.status !== 'Delivered' : true),
  dispatches: (a, _r, s) => a.scope !== 'supplier' || s.to !== 'Accepted',
  listings: (a, r) => a.scope !== 'supplier' || r.status !== 'Waiting',
  disputes: (a, r, s) => (r.status === 'Escalated') === (a.scope === 'platform') && (a.scope !== 'supplier' || s.to !== 'Closed'),
  drawings: (a, r) => a.scope !== 'client' || r.status === 'Waiting',
  verifications: (a) => a.scope === 'platform',
};
for (const [k, f] of Object.entries(offers)) (hooks[k] ??= {}).offers = f;
hooks.tenants = { noCreate: 'Use POST /platform/companies' };
hooks.leads = {
  onStep: async (_db, a, _row, s) => {
    if (s.to === 'Won' && !allowed(a, 'clients', 'approve')) throw denied();
  },
};
