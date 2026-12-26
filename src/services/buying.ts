import { requirePermission } from '../access.js';
import { all, one, type Actor, type Db } from '../db.js';
import { bad, conflict, denied } from '../errors.js';
import { audit, isId, nextNumber, read, setStatus } from '../engine.js';
import { addCost, notify, round2, today } from './shared.js';
import { matchInvoice } from './rules.js';

/** All quotations for a request with delivered totals, so they can be compared fairly. */
export async function compare(db: Db, a: Actor, rfqId: string) {
  requirePermission(a, 'procurement', 'view');
  const rfq = await read(db, a, 'rfqs', rfqId);
  const list = await all(
    db,
    `select q.id, q.number as no, p.name as supplier, q.rate, q.qty, q.freight, q.gst, q.arrives, q.terms, q.valid, q.cert as certificate, q.status, round(q.rate * q.qty, 2) as material, round((q.rate * q.qty + q.freight), 2) as "beforeTax", round((q.rate * q.qty + q.freight) * q.gst / 100, 2) as tax, round((q.rate * q.qty + q.freight) * (1 + q.gst / 100), 2) as total, q.arrives > r.needed as late from quotations q join partners p on p.id = q.partner_id join rfqs r on r.id = q.rfq_id where q.rfq_id = $1 order by total`,
    [rfqId],
  );
  const live = list.filter((q) => q.status !== 'Rejected');
  const onTime = live.filter((q) => !q.late);
  return { rfq, quotations: list, lowestId: live[0]?.id ?? null, recommendedId: (onTime[0] ?? live[0])?.id ?? null };
}
export async function orderFromQuotation(db: Db, a: Actor, quotationId: string, input: { reason?: string; requisitionId?: string }) {
  requirePermission(a, 'procurement', 'create');
  if (!isId(quotationId)) throw bad('This quotation was not found');
  const q = await one(db, 'select rfq_id, partner_id, status, valid from quotations where id = $1', [quotationId]);
  if (!q) throw bad('This quotation was not found');
  await db.query('select 1 from rfqs where id = $1 for update', [q.rfq_id]);
  const c = await compare(db, a, q.rfq_id);
  if (c.rfq.status !== 'Open') throw conflict('An order was already placed or the request is closed', 'closed');
  if (q.valid < today()) throw conflict('This quotation is no longer valid. Ask the supplier for a new one.', 'expired');
  const pick = c.quotations.find((x) => x.id === quotationId)!;
  if (pick.status !== 'Received') throw conflict('This quotation is not open', 'closed');
  if (quotationId !== c.lowestId && !input.reason?.trim())
    throw bad('Give a reason, because the lowest total was not chosen', { reason: 'Give a reason' });
  if (pick.total > a.approveLimit) throw denied('This amount is above your approval limit');
  if (input.requisitionId) {
    const r = isId(input.requisitionId)
      ? await one(db, 'select status from requisitions where id = $1 for update', [input.requisitionId])
      : undefined;
    if (r?.status !== 'Approved') throw conflict('The requisition must be approved first', 'not_approved');
  }
  // Add the marketplace supplier to this company's own list the first time it is used.
  let s = await one(db, 'select id from suppliers where partner_id = $1', [q.partner_id]);
  if (!s) {
    const p = await one(db, 'select name, profile from partners where id = $1', [q.partner_id]);
    s = await one(
      db,
      `insert into suppliers (tenant_id, partner_id, name, category, contact, phone, city, rating, ontime, verified, created_by) values ($1,$2,$3,'Marketplace',$4,$5,$6,0,0,'Verified',$7) returning id`,
      [a.tenantId, q.partner_id, p.name, p.profile.contact ?? '', p.profile.phone ?? '', p.profile.city ?? '', a.userId],
    );
  }
  const no = await nextNumber(db, a.tenantId!, 'orders');
  const o = await one(
    db,
    `insert into purchase_orders (tenant_id, number, item, qty, unit, supplier_id, project_id, cost_code, amount, doc_date, due, received, status, quotation_id, created_by, updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,'New',$12,$13,$13) returning id`,
    [
      a.tenantId,
      no,
      c.rfq.item,
      pick.qty,
      c.rfq.unit,
      s!.id,
      c.rfq.projectId,
      c.rfq.code,
      pick.total,
      today(),
      pick.arrives,
      quotationId,
      a.userId,
    ],
  );
  await setStatus(db, a, 'quotations', quotationId, 'Selected');
  await db.query(`update quotations set status = 'Rejected', updated_at = now() where rfq_id = $1 and id <> $2 and status = 'Received'`, [
    q.rfq_id,
    quotationId,
  ]);
  await setStatus(db, a, 'rfqs', q.rfq_id, 'Ordered');
  if (input.requisitionId) await setStatus(db, a, 'requisitions', input.requisitionId, 'Ordered');
  await addCost(db, a, 'committed', c.rfq.projectId, c.rfq.code, pick.beforeTax, { type: 'orders', id: o!.id, label: no });
  const row = await read(db, a, 'orders', o!.id);
  await audit(db, a, 'Created from quotation', 'orders', row, {
    after: { quotation: pick.no, total: pick.total },
    note: input.reason?.trim() || 'Lowest total',
  });
  return row;
}
export type ReceiptInput = {
  orderId: string;
  accepted: number;
  rejected?: number;
  reason?: string;
  vehicle: string;
  date?: string;
  storeId: string;
  materialId?: string;
};
/** Records a delivery. Stock, the order and the project cost change together or not at all. */
export async function receiveGoods(db: Db, a: Actor, i: ReceiptInput) {
  requirePermission(a, 'goodsReceipt', 'create');
  const o = isId(i.orderId) ? await one(db, 'select * from purchase_orders where id = $1 for update', [i.orderId]) : undefined;
  if (!o) throw bad('This order was not found', { orderId: 'Not found' });
  if (['Received', 'Declined'].includes(o.status)) throw conflict(`This order is ${o.status.toLowerCase()}`, 'closed');
  const rejected = i.rejected ?? 0;
  const left = round2(o.qty - o.received);
  if (i.accepted + rejected <= 0) throw bad('Enter the count', { accepted: 'Enter the count' });
  if (i.accepted > left) throw conflict(`Only ${left} ${o.unit} are still expected on this order`, 'too_many');
  if (rejected > 0 && !i.reason?.trim()) throw bad('Say why some were rejected', { reason: 'Give a reason' });
  const m = i.materialId
    ? await one(db, 'select id from materials where id = $1', [i.materialId])
    : await one(
        db,
        `select id from materials where name = $1 or $1 like name || '%' or name like $1 || '%' order by name = $1 desc limit 1`,
        [o.item],
      );
  if (!m) throw bad('Choose which material this is', { materialId: `No material is called ${o.item}` });
  const st = isId(i.storeId) ? await one(db, 'select id from stores where id = $1', [i.storeId]) : undefined;
  if (!st) throw bad('Choose the store', { storeId: 'Not found' });
  const no = await nextNumber(db, a.tenantId!, 'grns');
  const date = i.date ?? today();
  const g = await one(
    db,
    `insert into goods_receipts (tenant_id, number, order_id, supplier_id, doc_date, vehicle, ordered, accepted, rejected, reason, by_person, status, created_by, updated_by) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Posted',$12,$12) returning id`,
    [a.tenantId, no, o.id, o.supplier_id, date, i.vehicle, o.qty, i.accepted, rejected, i.reason ?? null, a.name, a.userId],
  );
  if (i.accepted > 0) {
    await db.query(
      `insert into stock_ledger (tenant_id, material_id, store_id, qty, source_type, source_id, user_id) values ($1,$2,$3,$4,'grns',$5,$6)`,
      [a.tenantId, m.id, st.id, i.accepted, g!.id, a.userId],
    );
    await db.query(
      `insert into stock_moves (tenant_id, number, kind, doc_date, material_id, store_id, other, qty, unit, by_person, reason, status, created_by, updated_by) values ($1,$2,'Receipt',$3,$4,$5,(select name from suppliers where id = $6),$7,$8,$9,$10,'Posted',$11,$11)`,
      [
        a.tenantId,
        no,
        date,
        m.id,
        st.id,
        o.supplier_id,
        i.accepted,
        o.unit,
        a.name,
        `${o.number}${rejected ? `, ${rejected} rejected` : ''}`,
        a.userId,
      ],
    );
    const net = (o.amount / o.qty) * i.accepted;
    const gst = (await one(db, `select value from tenant_settings where tenant_id = $1 and key = 'tax'`, [a.tenantId]))?.value.gst ?? 18;
    await addCost(db, a, 'actual', o.project_id, o.cost_code, net / (1 + gst / 100), { type: 'grns', id: g!.id, label: no });
  }
  await db.query(
    `update purchase_orders set received = received + $2, status = case when received + $2 >= qty then 'Received' else 'Part received' end, version = version + 1, updated_at = now(), updated_by = $3 where id = $1`,
    [o.id, i.accepted, a.userId],
  );
  const row = await read(
    db,
    { ...a, permissions: new Map([...a.permissions, ['goodsReceipt', new Set(['view', 'create'])]]) },
    'grns',
    g!.id,
  );
  await audit(db, a, 'Received goods', 'grns', row, { after: { order: o.number, accepted: i.accepted, rejected } });
  if (rejected) {
    const buyers = await all(
      db,
      `select m.user_id from memberships m join role_permissions p on p.role_id = m.role_id where m.tenant_id = $1 and m.status = 'Active' and p.module = 'procurement' and 'create' = any(p.actions)`,
      [a.tenantId],
    );
    await notify(
      db,
      a,
      buyers.map((b) => b.user_id),
      `${rejected} ${o.unit} rejected on ${o.number}`,
      i.reason ?? '',
      'grns',
      g!.id,
    );
  }
  return row;
}
export { matchInvoice };
