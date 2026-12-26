-- Ledgers, approvals, attendance and the rules that must hold whatever the API does.
alter table memberships add foreign key (tenant_id, client_id) references clients (tenant_id, id);
alter table contractors add column partner_id uuid references partners(id);
alter table suppliers add column partner_id uuid references partners(id);
create unique index contractors_partner on contractors (tenant_id, partner_id);
create unique index suppliers_partner on suppliers (tenant_id, partner_id);
alter table purchase_orders add foreign key (tenant_id, quotation_id) references quotations (tenant_id, id);
create unique index one_order_per_quotation on purchase_orders (quotation_id);
alter table measurements add foreign key (tenant_id, ra_bill_id) references ra_bills (tenant_id, id);
alter table measurements add check (accepted <= claimed);
create unique index one_live_quotation on quotations (rfq_id, partner_id) where status <> 'Rejected';
create unique index supplier_invoice_number on supplier_invoices (tenant_id, supplier_id, number);
create unique index voucher_source on vouchers (source_type, source_id, kind) where source_id is not null and status <> 'Reversed';

create function app.my_contractors() returns setof uuid language sql stable security definer set search_path = public as $$ select id from contractors where partner_id = app.partner_id() $$;
create function app.my_suppliers() returns setof uuid language sql stable security definer set search_path = public as $$ select id from suppliers where partner_id = app.partner_id() $$;
-- Finds the business behind a contractor's or supplier's sign-in. Only a builder's staff may ask, and only confirmed accounts are found.
create function app.find_partner(k text, login text) returns table (id uuid, name text) language sql stable security definer set search_path = public as $$
  select p.id, p.name from users u join memberships m on m.user_id = u.id and m.scope = k and m.status = 'Active' join partners p on p.id = m.partner_id
  where app.scope() = 'staff' and u.status = 'Active' and login in (lower(u.email), u.phone) order by p.name limit 1 $$;
create function app.my_projects() returns setof uuid language sql stable security definer set search_path = public as $$ select id from projects where client_id = app.client_id() and tenant_id = app.tenant_id() $$;
create function app.can_site(s uuid) returns boolean language sql stable security definer set search_path = public as $$ select s is null or exists (select 1 from sites where id = s and app.can_project(project_id)) $$;
create function app.tenant_count(t uuid, what text) returns numeric language sql stable security definer set search_path = public as $$
  select case when app.scope() = 'platform' or t = app.tenant_id() then case what
    when 'projects' then (select count(*) from projects where tenant_id = t)
    when 'users' then (select count(*) from memberships where tenant_id = t and scope = 'staff' and status = 'Active')
    when 'storage' then (select round(100 * coalesce(sum(f.size), 0) / nullif(max(p.storage) * 1024 * 1024 * 1024, 0), 2) from tenants x join platform_plans p on p.id = x.plan_id left join files f on f.tenant_id = x.id where x.id = t)
  end end $$;

-- Stock ------------------------------------------------------------------
create table stock_balances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  material_id uuid not null, store_id uuid not null,
  on_hand numeric(18,4) not null default 0 check (on_hand >= 0),
  reserved numeric(18,4) not null default 0 check (reserved >= 0),
  reorder numeric(18,4) not null default 0 check (reorder >= 0),
  foreign key (tenant_id, material_id) references materials (tenant_id, id),
  foreign key (tenant_id, store_id) references stores (tenant_id, id),
  unique (material_id, store_id)
);
create index on stock_balances (store_id);
create table stock_ledger (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id),
  material_id uuid not null, store_id uuid not null,
  qty numeric(18,4) not null check (qty <> 0),
  balance numeric(18,4),
  source_type text not null, source_id uuid not null, leg text not null default 'main',
  at timestamptz not null default now(), user_id uuid,
  foreign key (tenant_id, material_id) references materials (tenant_id, id),
  foreign key (tenant_id, store_id) references stores (tenant_id, id),
  unique (source_type, source_id, leg)
);
create index on stock_ledger (material_id, store_id, id desc);
-- The balance changes only when a ledger row is added. A balance below zero is refused by the check above.
create function app.post_stock() returns trigger language plpgsql security definer set search_path = public as $$ begin
  insert into stock_balances (tenant_id, material_id, store_id) values (new.tenant_id, new.material_id, new.store_id) on conflict (material_id, store_id) do nothing;
  update stock_balances set on_hand = on_hand + new.qty where material_id = new.material_id and store_id = new.store_id returning on_hand into new.balance;
  return new;
end $$;
create trigger post_stock before insert on stock_ledger for each row execute function app.post_stock();
create trigger stock_fixed before update or delete on stock_ledger for each row execute function app.block_change();

-- Project cost -------------------------------------------------------------
create table cost_entries (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id),
  cost_code_id uuid not null, kind text not null check (kind in ('committed', 'actual')),
  amount numeric(18,2) not null, source_type text not null, source_id uuid not null, source_label text,
  at timestamptz not null default now(), user_id uuid,
  foreign key (tenant_id, cost_code_id) references cost_codes (tenant_id, id),
  unique (source_type, source_id, kind, cost_code_id)
);
create index on cost_entries (cost_code_id, kind);
create trigger cost_fixed before update or delete on cost_entries for each row execute function app.block_change();

-- Accounts -----------------------------------------------------------------
create unique index accounts_code on accounts (tenant_id, code);
create table journal_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  entry_date date not null, narration text not null,
  source_type text not null, source_id uuid not null, reversal_of uuid references journal_entries(id),
  posted_at timestamptz not null default now(), posted_by uuid,
  unique (tenant_id, id), unique (reversal_of)
);
create index on journal_entries (tenant_id, entry_date);
create unique index journal_source on journal_entries (source_type, source_id) where reversal_of is null;
create table journal_lines (
  id bigint generated always as identity primary key,
  tenant_id uuid not null, entry_id uuid not null, account_id uuid not null, project_id uuid,
  debit numeric(18,2) not null default 0 check (debit >= 0), credit numeric(18,2) not null default 0 check (credit >= 0),
  check ((debit > 0) <> (credit > 0)),
  foreign key (tenant_id, entry_id) references journal_entries (tenant_id, id),
  foreign key (tenant_id, account_id) references accounts (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on journal_lines (account_id);
create index on journal_lines (entry_id);
create function app.check_balance() returns trigger language plpgsql security definer set search_path = public as $$ declare d numeric; begin
  select sum(debit) - sum(credit) into d from journal_lines where entry_id = new.entry_id;
  if d <> 0 then raise exception 'Journal entry does not balance, difference %', d using errcode = 'BS003'; end if;
  return null;
end $$;
create constraint trigger journal_balances after insert on journal_lines deferrable initially deferred for each row execute function app.check_balance();
create function app.check_period() returns trigger language plpgsql security definer set search_path = public as $$ begin
  if not exists (select 1 from periods where tenant_id = new.tenant_id and new.entry_date between from_date and to_date and status = 'Open') and new.source_type <> 'opening' then
    raise exception 'The financial period for % is closed or does not exist', new.entry_date using errcode = 'BS004';
  end if; return new;
end $$;
create trigger journal_period before insert on journal_entries for each row execute function app.check_period();
create trigger journal_fixed before update or delete on journal_entries for each row execute function app.block_change();
create trigger journal_lines_fixed before update or delete on journal_lines for each row execute function app.block_change();
create function app.account_balance(a uuid) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce(sum(l.debit - l.credit), 0) from journal_lines l where l.account_id = a and l.tenant_id = app.tenant_id() $$;

-- Approvals ------------------------------------------------------------------
create table workflow_steps (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null, workflow_id uuid not null, position integer not null, role_id uuid not null,
  above numeric(18,2) not null default 0 check (above >= 0), hours integer not null default 24 check (hours > 0),
  foreign key (tenant_id, workflow_id) references workflows (tenant_id, id) on delete cascade,
  foreign key (tenant_id, role_id) references roles (tenant_id, id),
  unique (workflow_id, position)
);
create table approval_decisions (
  id bigint generated always as identity primary key,
  tenant_id uuid not null references tenants(id), resource text not null, record_id uuid not null,
  step integer not null, role_id uuid, user_id uuid not null references users(id),
  decision text not null check (decision in ('Approved', 'Returned')), note text, at timestamptz not null default now()
);
create index on approval_decisions (resource, record_id, id);
create trigger approvals_fixed before update or delete on approval_decisions for each row execute function app.block_change();

-- Attendance ---------------------------------------------------------------------
create table attendance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id), worker_id uuid not null, site_id uuid not null,
  work_date date not null, mark text not null check (mark in ('P', 'H', 'A')), method text not null default 'manual' check (method in ('manual', 'qr', 'gps', 'selfie')),
  captured_at timestamptz not null default now(), recorded_by uuid, approved_at timestamptz, approved_by uuid,
  foreign key (tenant_id, worker_id) references workers (tenant_id, id), foreign key (tenant_id, site_id) references sites (tenant_id, id),
  unique (worker_id, work_date)
);
create index on attendance (tenant_id, work_date);
-- Approved days stay as they are unless an approved correction changes them.
create function app.attendance_lock() returns trigger language plpgsql as $$ begin
  if old.approved_at is not null and new.mark is distinct from old.mark and coalesce(app.ctx('correction'), '') <> 'yes' then
    raise exception 'Attendance for % is approved. Ask for a correction.', old.work_date using errcode = 'BS005';
  end if; return new;
end $$;
create trigger attendance_lock before update on attendance for each row execute function app.attendance_lock();

-- Entries from the phone app, kept as sent. client_id makes a repeated send harmless.
create table mobile_entries (
  id uuid primary key default gen_random_uuid(), tenant_id uuid not null references tenants(id), user_id uuid not null references users(id),
  client_id text not null, kind text not null, title text not null, "values" jsonb not null, captured_at timestamptz not null, received_at timestamptz not null default now(),
  result text not null default 'stored' check (result in ('stored', 'applied', 'conflict')), detail text, resource text, record_id uuid,
  unique (user_id, client_id)
);
create index on mobile_entries (tenant_id, received_at desc);
