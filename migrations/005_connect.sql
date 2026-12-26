-- What the web portals need on top of the record types.
create function app.my_builders() returns table (id uuid, builder text) language sql stable security definer set search_path = public as $$
  select c.id, t.name from contractors c join tenants t on t.id = c.tenant_id where app.scope() = 'contractor' and c.partner_id = app.partner_id()
  union all select s.id, t.name from suppliers s join tenants t on t.id = s.tenant_id where app.scope() = 'supplier' and s.partner_id = app.partner_id() $$;
create function app.platform_usage() returns table (id uuid, company text, active numeric, actions numeric, reports numeric, mobile numeric, storage numeric) language sql stable security definer set search_path = public as $$
  select t.id, t.name,
    (select count(distinct m.user_id) from memberships m join users u on u.id = m.user_id where m.tenant_id = t.id and m.scope = 'staff' and u.last_active > now() - interval '7 days'),
    (select count(*) from audit_log a where a.tenant_id = t.id and a.at > now() - interval '7 days'),
    (select count(*) from daily_reports r where r.tenant_id = t.id and r.created_at > now() - interval '7 days'),
    (select count(*) from mobile_entries e where e.tenant_id = t.id and e.received_at > now() - interval '7 days'),
    (select round(coalesce(sum(f.size), 0) / 1073741824.0, 3) from files f where f.tenant_id = t.id)
  from tenants t where app.scope() = 'platform' order by t.name $$;
create function app.platform_team() returns table (id uuid, name text, email text, mfa boolean, "lastActive" timestamptz, status text) language sql stable security definer set search_path = public as $$
  select m.id, u.name, u.email, u.mfa, u.last_active, case when m.status = 'Inactive' then 'Inactive' else u.status end from memberships m join users u on u.id = m.user_id where app.scope() = 'platform' and m.scope = 'platform' order by u.name $$;
revoke all on function app.my_builders(), app.platform_usage(), app.platform_team() from public;
grant execute on function app.my_builders(), app.platform_usage(), app.platform_team() to buildsphere_app;

-- Portal files without a builder belong to one business only. The platform team reads the ones sent for verification.
drop policy partner on files;
create policy partner on files using (app.scope() in ('contractor', 'supplier') and partner_id = app.partner_id()) with check (app.scope() in ('contractor', 'supplier') and partner_id = app.partner_id());
create policy verification on files for select using (app.scope() = 'platform' and resource = 'verifications');

-- Support tickets, plan invoices and data requests belong to the platform, so all companies share one series for each.
create sequence ticket_number start 5001;
create sequence plan_invoice_number start 9001;
create sequence data_request_number start 101;
grant usage on ticket_number, plan_invoice_number, data_request_number to buildsphere_app;
