-- Row-level security: what each kind of signed-in user can reach, enforced by PostgreSQL itself.

alter table leads enable row level security;
create policy staff on leads using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table followups enable row level security;
create policy staff on followups using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table site_visits enable row level security;
create policy staff on site_visits using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table clients enable row level security;
create policy staff on clients using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table client_quotations enable row level security;
create policy staff on client_quotations using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table projects enable row level security;
create policy staff on projects using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(id));
create policy client_select on projects for select using (app.scope() = 'client' and client_id = app.client_id());

alter table complaints enable row level security;
create policy staff on complaints using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy client_select on complaints for select using (app.scope() = 'client' and client_id = app.client_id());
create policy client_insert on complaints for insert with check (app.scope() = 'client' and client_id = app.client_id());

alter table sites enable row level security;
create policy staff on sites using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table work_packages enable row level security;
create policy staff on work_packages using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table milestones enable row level security;
create policy staff on milestones using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy client_select on milestones for select using (app.scope() = 'client' and project_id in (select app.my_projects()));

alter table tasks enable row level security;
create policy staff on tasks using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table daily_reports enable row level security;
create policy staff on daily_reports using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table project_issues enable row level security;
create policy staff on project_issues using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table change_requests enable row level security;
create policy staff on change_requests using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy client_select on change_requests for select using (app.scope() = 'client' and project_id in (select app.my_projects()));
create policy client_insert on change_requests for insert with check (app.scope() = 'client' and project_id in (select app.my_projects()));

alter table meeting_minutes enable row level security;
create policy staff on meeting_minutes using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table project_team enable row level security;
create policy staff on project_team using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table boqs enable row level security;
create policy staff on boqs using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table boq_items enable row level security;
create policy staff on boq_items using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table estimates enable row level security;
create policy staff on estimates using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table cost_codes enable row level security;
create policy staff on cost_codes using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table budget_revisions enable row level security;
create policy staff on budget_revisions using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table cost_code_map enable row level security;
create policy staff on cost_code_map using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table rate_parts enable row level security;
create policy staff on rate_parts using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table workers enable row level security;
create policy staff on workers using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table worker_docs enable row level security;
create policy staff on worker_docs using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table trades enable row level security;
create policy staff on trades using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table shifts enable row level security;
create policy staff on shifts using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table attendance_fixes enable row level security;
create policy staff on attendance_fixes using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table overtime enable row level security;
create policy staff on overtime using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table leave_requests enable row level security;
create policy staff on leave_requests using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table allocations enable row level security;
create policy staff on allocations using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table wage_rates enable row level security;
create policy staff on wage_rates using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table advances enable row level security;
create policy staff on advances using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table payrolls enable row level security;
create policy staff on payrolls using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table payroll_lines enable row level security;
create policy staff on payroll_lines using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table contractors enable row level security;
create policy staff on contractors using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table compliance enable row level security;
create policy staff on compliance using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy contractor_select on compliance for select using (app.scope() = 'contractor' and holder_id in (select app.my_contractors()));
create policy contractor_insert on compliance for insert with check (app.scope() = 'contractor' and holder_id in (select app.my_contractors()));
create policy contractor_update on compliance for update using (app.scope() = 'contractor' and holder_id in (select app.my_contractors())) with check (app.scope() = 'contractor' and holder_id in (select app.my_contractors()));

alter table agreements enable row level security;
create policy staff on agreements using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table work_orders enable row level security;
create policy staff on work_orders using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy contractor_select on work_orders for select using (app.scope() = 'contractor' and contractor_id in (select app.my_contractors()));

alter table amendments enable row level security;
create policy staff on amendments using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders));
create policy contractor_select on amendments for select using (app.scope() = 'contractor' and order_id in (select id from work_orders));

alter table work_order_items enable row level security;
create policy staff on work_order_items using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders));
create policy contractor_select on work_order_items for select using (app.scope() = 'contractor' and order_id in (select id from work_orders));

alter table measurements enable row level security;
create policy staff on measurements using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders));
create policy contractor_select on measurements for select using (app.scope() = 'contractor' and contractor_id in (select app.my_contractors()));
create policy contractor_insert on measurements for insert with check (app.scope() = 'contractor' and contractor_id in (select app.my_contractors()));

alter table ra_bills enable row level security;
create policy staff on ra_bills using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders));
create policy contractor_select on ra_bills for select using (app.scope() = 'contractor' and contractor_id in (select app.my_contractors()));

alter table retentions enable row level security;
create policy staff on retentions using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders));
create policy contractor_select on retentions for select using (app.scope() = 'contractor' and contractor_id in (select app.my_contractors()));

alter table materials enable row level security;
create policy staff on materials using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table categories enable row level security;
create policy staff on categories using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table conversions enable row level security;
create policy staff on conversions using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table stores enable row level security;
create policy staff on stores using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table stock_moves enable row level security;
create policy staff on stock_moves using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table stock_counts enable row level security;
create policy staff on stock_counts using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table batches enable row level security;
create policy staff on batches using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table requisitions enable row level security;
create policy staff on requisitions using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table suppliers enable row level security;
create policy staff on suppliers using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table listings enable row level security;
create policy platform on listings using (app.scope() = 'platform') with check (app.scope() = 'platform');
create policy buyers on listings for select using (app.scope() = 'staff' and status = 'Listed');
create policy supplier_select on listings for select using (app.scope() = 'supplier' and partner_id = app.partner_id());
create policy supplier_insert on listings for insert with check (app.scope() = 'supplier' and partner_id = app.partner_id());
create policy supplier_update on listings for update using (app.scope() = 'supplier' and partner_id = app.partner_id()) with check (app.scope() = 'supplier' and partner_id = app.partner_id());

alter table rfqs enable row level security;
create policy staff on rfqs using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy supplier_select on rfqs for select using (app.scope() = 'supplier' and (status = 'Open' or id in (select rfq_id from quotations)));

alter table quotations enable row level security;
create policy staff on quotations using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy supplier_select on quotations for select using (app.scope() = 'supplier' and partner_id = app.partner_id());
create policy supplier_insert on quotations for insert with check (app.scope() = 'supplier' and partner_id = app.partner_id());
create policy supplier_update on quotations for update using (app.scope() = 'supplier' and partner_id = app.partner_id()) with check (app.scope() = 'supplier' and partner_id = app.partner_id());

alter table purchase_orders enable row level security;
create policy staff on purchase_orders using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy supplier_select on purchase_orders for select using (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers()));
create policy supplier_update on purchase_orders for update using (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers())) with check (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers()));

alter table goods_receipts enable row level security;
create policy staff on goods_receipts using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders));
create policy supplier_select on goods_receipts for select using (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers()));

alter table supplier_invoices enable row level security;
create policy staff on supplier_invoices using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders));
create policy supplier_select on supplier_invoices for select using (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers()));
create policy supplier_insert on supplier_invoices for insert with check (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers()));

alter table disputes enable row level security;
create policy staff on disputes using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders));
create policy platform on disputes using (app.scope() = 'platform' and status in ('Escalated', 'Closed')) with check (app.scope() = 'platform');
create policy supplier_select on disputes for select using (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers()));
create policy supplier_insert on disputes for insert with check (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers()));
create policy supplier_update on disputes for update using (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers())) with check (app.scope() = 'supplier' and supplier_id in (select app.my_suppliers()));

alter table accounts enable row level security;
create policy staff on accounts using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table vouchers enable row level security;
create policy staff on vouchers using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table periods enable row level security;
create policy staff on periods using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table bills enable row level security;
create policy staff on bills using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table client_invoices enable row level security;
create policy staff on client_invoices using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy client_select on client_invoices for select using (app.scope() = 'client' and client_id = app.client_id());

alter table banks enable row level security;
create policy staff on banks using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table bank_lines enable row level security;
create policy staff on bank_lines using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table tax_entries enable row level security;
create policy staff on tax_entries using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table billing_plan enable row level security;
create policy staff on billing_plan using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table measurement_book enable row level security;
create policy staff on measurement_book using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table equipment enable row level security;
create policy staff on equipment using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table machine_moves enable row level security;
create policy staff on machine_moves using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table meter_logs enable row level security;
create policy staff on meter_logs using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table maintenance enable row level security;
create policy staff on maintenance using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table breakdowns enable row level security;
create policy staff on breakdowns using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table rental_contracts enable row level security;
create policy staff on rental_contracts using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table inspection_plans enable row level security;
create policy staff on inspection_plans using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table checklist_questions enable row level security;
create policy staff on checklist_questions using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table inspections enable row level security;
create policy staff on inspections using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table non_conformances enable row level security;
create policy staff on non_conformances using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table safety_checks enable row level security;
create policy staff on safety_checks using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table work_permits enable row level security;
create policy staff on work_permits using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table toolbox_talks enable row level security;
create policy staff on toolbox_talks using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table trainings enable row level security;
create policy staff on trainings using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table incidents enable row level security;
create policy staff on incidents using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table ppe_observations enable row level security;
create policy staff on ppe_observations using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table documents enable row level security;
create policy staff on documents using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy client_select on documents for select using (app.scope() = 'client' and project_id in (select app.my_projects()) and access = 'Client and team');

alter table drawings enable row level security;
create policy staff on drawings using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));
create policy client_select on drawings for select using (app.scope() = 'client' and project_id in (select app.my_projects()) and client_visible);
create policy client_update on drawings for update using (app.scope() = 'client' and project_id in (select app.my_projects()) and client_visible) with check (app.scope() = 'client' and project_id in (select app.my_projects()) and client_visible);

alter table transmittals enable row level security;
create policy staff on transmittals using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table document_downloads enable row level security;
create policy staff on document_downloads using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table report_schedules enable row level security;
create policy staff on report_schedules using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table cameras enable row level security;
create policy staff on cameras using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table zones enable row level security;
create policy staff on zones using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table watch_times enable row level security;
create policy staff on watch_times using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table detection_rules enable row level security;
create policy staff on detection_rules using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table alerts enable row level security;
create policy staff on alerts using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table ai_actions enable row level security;
create policy staff on ai_actions using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));

alter table drone_flights enable row level security;
create policy staff on drone_flights using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_project(project_id));

alter table ai_models enable row level security;
create policy staff on ai_models using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table workflows enable row level security;
create policy staff on workflows using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table notify_rules enable row level security;
create policy staff on notify_rules using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table integrations enable row level security;
create policy staff on integrations using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table plan_invoices enable row level security;
create policy own_company on plan_invoices for select using (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy platform on plan_invoices using (app.scope() = 'platform') with check (app.scope() = 'platform');

alter table legal_entities enable row level security;
create policy staff on legal_entities using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table branches enable row level security;
create policy staff on branches using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table departments enable row level security;
create policy staff on departments using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table units enable row level security;
create policy staff on units using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table number_series enable row level security;
create policy staff on number_series using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());

alter table messages enable row level security;
create policy staff on messages using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy client_select on messages for select using (app.scope() = 'client' and client_id = app.client_id());
create policy client_insert on messages for insert with check (app.scope() = 'client' and client_id = app.client_id());
create policy contractor_select on messages for select using (app.scope() = 'contractor' and contractor_id in (select app.my_contractors()));
create policy contractor_insert on messages for insert with check (app.scope() = 'contractor' and contractor_id in (select app.my_contractors()));

alter table tickets enable row level security;
create policy platform on tickets using (app.scope() = 'platform') with check (app.scope() = 'platform');
create policy staff on tickets using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy contractor_select on tickets for select using (app.scope() = 'contractor' and partner_id = app.partner_id());
create policy contractor_insert on tickets for insert with check (app.scope() = 'contractor' and partner_id = app.partner_id());
create policy supplier_select on tickets for select using (app.scope() = 'supplier' and partner_id = app.partner_id());
create policy supplier_insert on tickets for insert with check (app.scope() = 'supplier' and partner_id = app.partner_id());
create policy client_select on tickets for select using (app.scope() = 'client' and tenant_id = app.tenant_id());
create policy client_insert on tickets for insert with check (app.scope() = 'client' and tenant_id = app.tenant_id());

alter table progress enable row level security;
create policy staff on progress using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from work_orders));
create policy contractor_select on progress for select using (app.scope() = 'contractor' and order_id in (select id from work_orders));
create policy contractor_insert on progress for insert with check (app.scope() = 'contractor' and order_id in (select id from work_orders));

alter table partner_workers enable row level security;
create policy contractor_select on partner_workers for select using (app.scope() = 'contractor' and partner_id = app.partner_id());
create policy contractor_insert on partner_workers for insert with check (app.scope() = 'contractor' and partner_id = app.partner_id());
create policy contractor_update on partner_workers for update using (app.scope() = 'contractor' and partner_id = app.partner_id()) with check (app.scope() = 'contractor' and partner_id = app.partner_id());
create policy contractor_delete on partner_workers for delete using (app.scope() = 'contractor' and partner_id = app.partner_id());

alter table dispatches enable row level security;
create policy staff on dispatches using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders));
create policy supplier_select on dispatches for select using (app.scope() = 'supplier' and order_id in (select id from purchase_orders));
create policy supplier_insert on dispatches for insert with check (app.scope() = 'supplier' and order_id in (select id from purchase_orders));
create policy supplier_update on dispatches for update using (app.scope() = 'supplier' and order_id in (select id from purchase_orders)) with check (app.scope() = 'supplier' and order_id in (select id from purchase_orders));

alter table delivery_proofs enable row level security;
create policy staff on delivery_proofs using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders));
create policy supplier_select on delivery_proofs for select using (app.scope() = 'supplier' and order_id in (select id from purchase_orders));
create policy supplier_insert on delivery_proofs for insert with check (app.scope() = 'supplier' and order_id in (select id from purchase_orders));

alter table reviews enable row level security;
create policy staff on reviews using (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and order_id in (select id from purchase_orders));
create policy supplier_select on reviews for select using (app.scope() = 'supplier' and order_id in (select id from purchase_orders));
create policy supplier_update on reviews for update using (app.scope() = 'supplier' and order_id in (select id from purchase_orders)) with check (app.scope() = 'supplier' and order_id in (select id from purchase_orders));

alter table platform_plans enable row level security;
create policy platform on platform_plans using (app.scope() = 'platform') with check (app.scope() = 'platform');

alter table subscriptions enable row level security;
create policy own_company on subscriptions for select using (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy platform on subscriptions using (app.scope() = 'platform') with check (app.scope() = 'platform');

alter table verifications enable row level security;
create policy platform on verifications using (app.scope() = 'platform') with check (app.scope() = 'platform');
create policy supplier_select on verifications for select using (app.scope() = 'supplier' and partner_id = app.partner_id());

alter table market_categories enable row level security;
create policy platform on market_categories using (app.scope() = 'platform') with check (app.scope() = 'platform');
create policy readers on market_categories for select using (app.scope() in ('staff', 'supplier'));

alter table commissions enable row level security;
create policy platform on commissions using (app.scope() = 'platform') with check (app.scope() = 'platform');
create policy readers on commissions for select using (app.scope() in ('staff', 'supplier'));

alter table ai_features enable row level security;
create policy platform on ai_features using (app.scope() = 'platform') with check (app.scope() = 'platform');

alter table platform_integrations enable row level security;
create policy platform on platform_integrations using (app.scope() = 'platform') with check (app.scope() = 'platform');

alter table broadcasts enable row level security;
create policy platform on broadcasts using (app.scope() = 'platform') with check (app.scope() = 'platform');

alter table backups enable row level security;
create policy platform on backups using (app.scope() = 'platform') with check (app.scope() = 'platform');

alter table data_requests enable row level security;
create policy own_company on data_requests for select using (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy platform on data_requests using (app.scope() = 'platform') with check (app.scope() = 'platform');

alter table tenants enable row level security;

-- Foundation tables -------------------------------------------------------
create function app.shares_company(u uuid) returns boolean language sql stable security definer set search_path = public as $$ select exists (select 1 from memberships where user_id = u and tenant_id = app.tenant_id()) $$;
do $$ declare t text; begin foreach t in array array['plan_modules','partners','users','roles','role_permissions','memberships','sessions','login_codes','rate_limits','outbox','tenant_settings','user_settings','notifications','files','audit_log','idempotency_keys','stock_balances','stock_ledger','cost_entries','journal_entries','journal_lines','workflow_steps','approval_decisions','attendance','mobile_entries'] loop
  execute format('alter table %I enable row level security', t);
  -- "system" is used only by sign-in code and by services that act after checking access themselves.
  execute format('create policy system on %I using (app.scope() = ''system'') with check (app.scope() = ''system'')', t);
end loop; end $$;
create policy system on tenants using (app.scope() = 'system') with check (app.scope() = 'system');
create policy system on platform_plans for select using (app.scope() = 'system');
create policy platform on tenants using (app.scope() = 'platform') with check (app.scope() = 'platform');
create policy own_company on tenants for select using (id = app.tenant_id());
create policy readers on platform_plans for select using (app.scope() = 'staff');
create policy platform on plan_modules using (app.scope() = 'platform') with check (app.scope() = 'platform');
create policy readers on plan_modules for select using (app.scope() = 'staff');
create policy visible on partners for select using (app.scope() in ('staff', 'platform') or id = app.partner_id());
create policy platform on partners for update using (app.scope() = 'platform') with check (app.scope() = 'platform');
create policy own on users for select using (id = app.user_id());
create policy company on users for select using (app.scope() = 'staff' and app.shares_company(id));
create policy platform on users for select using (app.scope() = 'platform' and exists (select 1 from memberships m where m.user_id = users.id and m.scope = 'platform'));
create policy company on roles using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy company on role_permissions using (role_id in (select id from roles)) with check (role_id in (select id from roles));
create policy company on memberships using (app.scope() = 'staff' and tenant_id = app.tenant_id()) with check (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy platform on memberships for select using (app.scope() = 'platform' and scope = 'platform');
create policy own on user_settings using (user_id = app.user_id()) with check (user_id = app.user_id());
create policy own_read on notifications for select using (user_id = app.user_id());
create policy own_update on notifications for update using (user_id = app.user_id()) with check (user_id = app.user_id());
create policy send on notifications for insert with check (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy own on idempotency_keys using (user_id = app.user_id()) with check (user_id = app.user_id());
do $$ declare t text; begin foreach t in array array['tenant_settings','stock_balances','stock_ledger','cost_entries','journal_entries','journal_lines','workflow_steps','approval_decisions','mobile_entries'] loop
  execute format('create policy staff on %I using (app.scope() = ''staff'' and tenant_id = app.tenant_id()) with check (app.scope() = ''staff'' and tenant_id = app.tenant_id())', t);
end loop; end $$;
create policy staff on attendance using (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id)) with check (app.scope() = 'staff' and tenant_id = app.tenant_id() and app.can_site(site_id));
create policy company on files using (app.scope() in ('staff', 'client') and tenant_id = app.tenant_id()) with check (app.scope() in ('staff', 'client') and tenant_id = app.tenant_id());
-- Partners reach a file only through a record they can read; the API checks the record first.
create policy partner on files using (app.scope() in ('contractor', 'supplier')) with check (app.scope() in ('contractor', 'supplier') and partner_id = app.partner_id());
create policy append on audit_log for insert with check (app.scope() <> 'none' and (tenant_id is null or tenant_id = app.tenant_id() or app.scope() in ('contractor', 'supplier', 'platform')) and user_id = app.user_id());
create policy company on audit_log for select using (app.scope() = 'staff' and tenant_id = app.tenant_id());
create policy platform on audit_log for select using (app.scope() = 'platform' and scope = 'platform');
create policy own on audit_log for select using (app.scope() in ('contractor', 'supplier', 'client') and user_id = app.user_id());

-- The display name of a linked record, for portal users who can see the link but not the record behind it.
create function app.label(r text, i uuid) returns text language sql stable security definer set search_path = public as $$ select case r
    when 'accounts' then (select name::text from accounts where id = i)
    when 'cameras' then (select name::text from cameras where id = i)
    when 'clients' then (select name::text from clients where id = i)
    when 'contractors' then (select name::text from contractors where id = i)
    when 'equipment' then (select code::text from equipment where id = i)
    when 'grns' then (select number::text from goods_receipts where id = i)
    when 'leads' then (select name::text from leads where id = i)
    when 'materials' then (select name::text from materials where id = i)
    when 'orders' then (select number::text from purchase_orders where id = i)
    when 'payrolls' then (select number::text from payrolls where id = i)
    when 'platformPlans' then (select name::text from platform_plans where id = i)
    when 'projects' then (select name::text from projects where id = i)
    when 'rfqs' then (select number::text from rfqs where id = i)
    when 'sites' then (select name::text from sites where id = i)
    when 'stores' then (select name::text from stores where id = i)
    when 'suppliers' then (select name::text from suppliers where id = i)
    when 'tasks' then (select title::text from tasks where id = i)
    when 'workOrderItems' then (select item::text from work_order_items where id = i)
    when 'workOrders' then (select number::text from work_orders where id = i)
    when 'workers' then (select name::text from workers where id = i)
  end $$;

-- The company behind one of the caller's own supplier or contractor records.
create function app.partner_company(i uuid) returns uuid language sql stable security definer set search_path = public as $$ select tenant_id from suppliers where id = i and partner_id = app.partner_id() union all select tenant_id from contractors where id = i and partner_id = app.partner_id() $$;

grant usage on schema public, app to buildsphere_app;
grant select, insert, update, delete on all tables in schema public to buildsphere_app;
grant usage on all sequences in schema public to buildsphere_app;
revoke update, delete, truncate on audit_log, stock_ledger, cost_entries, journal_entries, journal_lines, approval_decisions from buildsphere_app;
revoke insert, delete on stock_balances from buildsphere_app;
revoke update on stock_balances from buildsphere_app;
grant update (reserved, reorder) on stock_balances to buildsphere_app;
revoke all on all functions in schema app from public;
grant execute on all functions in schema app to buildsphere_app;
