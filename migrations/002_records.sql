-- Business tables. Every tenant table carries tenant_id, and references are checked within the same tenant.

create table leads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  contact text not null,
  kind text not null,
  place text not null,
  value numeric(18,2) not null check (value >= 0),
  source text not null,
  owner text not null,
  next date not null,
  status text not null default 'New' check (status in ('New', 'Site visit', 'Estimate sent', 'Negotiation', 'Won', 'Lost')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
create index on leads (tenant_id, status, created_at desc);

create table followups (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  subject text not null,
  lead_id uuid not null,
  kind text not null,
  on_date date not null,
  owner text not null,
  note text,
  status text not null default 'Planned' check (status in ('Planned', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, lead_id) references leads (tenant_id, id)
);
create index on followups (tenant_id, status, created_at desc);
create index on followups (lead_id);

create table site_visits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  place text not null,
  lead_id uuid not null,
  on_date date not null,
  by_person text not null,
  access text not null,
  ground text not null,
  needs text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, lead_id) references leads (tenant_id, id)
);
create index on site_visits (tenant_id, created_at desc);
create index on site_visits (lead_id);

create table clients (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  contact text not null,
  phone text not null,
  city text not null,
  kind text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
create index on clients (tenant_id, status, created_at desc);

create table client_quotations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  client text not null,
  work text not null,
  amount numeric(18,2) not null check (amount >= 0),
  valid date not null,
  by_person text not null,
  status text not null default 'Waiting' check (status in ('Sent', 'Waiting', 'Accepted', 'Rejected', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number)
);
create index on client_quotations (tenant_id, status, created_at desc);

create table projects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  client_id uuid not null,
  place text not null,
  kind text not null,
  manager text not null,
  start_date date not null,
  finish date not null,
  done numeric(6,2) not null check (done >= 0),
  planned numeric(6,2) not null check (planned >= 0),
  budget numeric(18,2) not null check (budget >= 0),
  forecast numeric(18,2) not null check (forecast >= 0),
  status text not null default 'Draft' check (status in ('Draft', 'Planning', 'On track', 'Slipping', 'At risk', 'On hold', 'Completed', 'Closed')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, client_id) references clients (tenant_id, id)
);
create index on projects (tenant_id, status, created_at desc);
create index on projects (client_id);

create table complaints (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  subject text not null,
  client_id uuid not null,
  project_id uuid not null,
  raised date not null,
  owner text not null,
  detail text,
  status text not null default 'Open' check (status in ('In progress', 'Open', 'Closed', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, client_id) references clients (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on complaints (tenant_id, status, created_at desc);
create index on complaints (client_id);
create index on complaints (project_id);

create table sites (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  project_id uuid not null,
  address text not null,
  engineer text not null,
  workers numeric(18,4) not null check (workers >= 0),
  store text not null,
  fence numeric(18,4) not null check (fence >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on sites (tenant_id, status, created_at desc);
create index on sites (project_id);

create table work_packages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  code text not null,
  name text not null,
  project_id uuid not null,
  phase text not null,
  owner text not null,
  start_date date not null,
  finish date not null,
  done numeric(6,2) not null check (done >= 0),
  status text not null default 'Planned' check (status in ('Done', 'In progress', 'Planned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on work_packages (tenant_id, status, created_at desc);
create index on work_packages (project_id);

create table milestones (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  project_id uuid not null,
  due date not null,
  forecast date not null,
  share numeric(6,2) not null check (share >= 0),
  owner text not null,
  status text not null default 'Planned' check (status in ('Done', 'In progress', 'Planned', 'Overdue')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on milestones (tenant_id, status, created_at desc);
create index on milestones (project_id);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  title text not null,
  project_id uuid not null,
  trade text not null,
  floor text not null,
  who text not null,
  start_date date not null,
  due date not null,
  done numeric(6,2) not null check (done >= 0),
  priority text not null,
  note text,
  status text not null default 'To do' check (status in ('In progress', 'Blocked', 'To do', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on tasks (tenant_id, status, created_at desc);
create index on tasks (project_id);

create table daily_reports (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  doc_date date not null,
  site_id uuid not null,
  by_person text not null,
  weather text not null,
  present numeric(18,4) not null check (present >= 0),
  work text,
  material text not null,
  issues numeric(18,4) not null check (issues >= 0),
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on daily_reports (tenant_id, status, created_at desc);
create index on daily_reports (site_id);

create table project_issues (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  title text not null,
  project_id uuid not null,
  kind text not null,
  impact text not null,
  owner text not null,
  raised date not null,
  action text,
  status text not null default 'Open' check (status in ('Open', 'In progress', 'Closed', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on project_issues (tenant_id, status, created_at desc);
create index on project_issues (project_id);

create table change_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  title text not null,
  project_id uuid not null,
  by_person text not null,
  cost numeric(18,2) not null,
  days numeric(18,4) not null,
  reason text,
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on change_requests (tenant_id, status, created_at desc);
create index on change_requests (project_id);

create table meeting_minutes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  title text not null,
  project_id uuid not null,
  on_date date not null,
  chair text not null,
  people text not null,
  decisions text,
  actions numeric(18,4) not null check (actions >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on meeting_minutes (tenant_id, created_at desc);
create index on meeting_minutes (project_id);

create table project_team (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  role text not null,
  project_id uuid not null,
  phone text not null,
  from_date date not null,
  share numeric(6,2) not null check (share >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on project_team (tenant_id, created_at desc);
create index on project_team (project_id);

create table boqs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  project_id uuid not null,
  rev numeric(18,4) not null check (rev >= 0),
  items numeric(18,4) not null check (items >= 0),
  amount numeric(18,2) not null check (amount >= 0),
  doc_date date not null,
  by_person text not null,
  change text,
  status text not null default 'Draft' check (status in ('Draft', 'Approved', 'Replaced', 'Waiting', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on boqs (tenant_id, status, created_at desc);
create index on boqs (project_id);

create table boq_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  item text not null,
  description text not null,
  section text not null,
  unit text not null,
  qty numeric(18,4) not null check (qty >= 0),
  rate numeric(18,2) not null check (rate >= 0),
  code text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on boq_items (tenant_id, created_at desc);

create table estimates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  work text not null,
  client text not null,
  area numeric(18,4) not null check (area >= 0),
  direct numeric(18,2) not null check (direct >= 0),
  overhead numeric(6,2) not null check (overhead >= 0),
  margin numeric(6,2) not null check (margin >= 0),
  amount numeric(18,2) not null check (amount >= 0),
  version_no numeric(18,4) not null check (version_no >= 0),
  status text not null default 'Draft' check (status in ('Approved', 'Waiting', 'Draft', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number)
);
create index on estimates (tenant_id, status, created_at desc);

create table cost_codes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  code text not null,
  name text not null,
  project_id uuid not null,
  estimate numeric(18,2) not null check (estimate >= 0),
  budget numeric(18,2) not null check (budget >= 0),
  forecast numeric(18,2) not null check (forecast >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, project_id, code),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on cost_codes (tenant_id, created_at desc);
create index on cost_codes (project_id);

create table budget_revisions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  project_id uuid not null,
  from_value numeric(18,2) not null check (from_value >= 0),
  to_value numeric(18,2) not null check (to_value >= 0),
  reason text,
  by_person text not null,
  doc_date date not null,
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on budget_revisions (tenant_id, status, created_at desc);
create index on budget_revisions (project_id);

create table cost_code_map (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  code text not null,
  name text not null,
  boq text not null,
  buys text not null,
  package text not null,
  ledger text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on cost_code_map (tenant_id, created_at desc);

create table rate_parts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  part text not null,
  item text not null,
  kind text not null,
  qty numeric(18,4) not null check (qty >= 0),
  unit text not null,
  rate numeric(18,2) not null check (rate >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on rate_parts (tenant_id, created_at desc);

create table workers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  trade text not null,
  employer text not null,
  site_id uuid not null,
  phone text not null,
  wage numeric(18,2) not null check (wage >= 0),
  joined date not null,
  emergency text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on workers (tenant_id, status, created_at desc);
create index on workers (site_id);

create table worker_docs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  doc text not null,
  worker_id uuid not null,
  issued date not null,
  expires date not null,
  checked text not null,
  status text not null default 'Valid' check (status in ('Valid', 'Expiring', 'Expired')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, worker_id) references workers (tenant_id, id)
);
create index on worker_docs (tenant_id, status, created_at desc);
create index on worker_docs (worker_id);

create table trades (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  skill text not null,
  min numeric(18,2) not null check (min >= 0),
  max numeric(18,2) not null check (max >= 0),
  ticket text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on trades (tenant_id, created_at desc);

create table shifts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  starts text not null,
  ends text not null,
  rest numeric(18,4) not null check (rest >= 0),
  grace numeric(18,4) not null check (grace >= 0),
  sites text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on shifts (tenant_id, status, created_at desc);

create table attendance_fixes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  worker_id uuid not null,
  doc_date date not null,
  was text not null,
  wants text not null,
  reason text,
  by_person text not null,
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, worker_id) references workers (tenant_id, id)
);
create index on attendance_fixes (tenant_id, status, created_at desc);
create index on attendance_fixes (worker_id);

create table overtime (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  worker_id uuid not null,
  doc_date date not null,
  hours numeric(18,4) not null check (hours >= 0),
  rate numeric(18,2) not null check (rate >= 0),
  amount numeric(18,2) not null check (amount >= 0),
  reason text,
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, worker_id) references workers (tenant_id, id)
);
create index on overtime (tenant_id, status, created_at desc);
create index on overtime (worker_id);

create table leave_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  who text not null,
  kind text not null,
  from_date date not null,
  to_date date not null,
  days numeric(18,4) not null check (days >= 0),
  reason text,
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on leave_requests (tenant_id, status, created_at desc);

create table allocations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  worker_id uuid not null,
  project_id uuid not null,
  task_id uuid not null,
  from_date date not null,
  to_date date not null,
  shift text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, worker_id) references workers (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id),
  foreign key (tenant_id, task_id) references tasks (tenant_id, id)
);
create index on allocations (tenant_id, status, created_at desc);
create index on allocations (worker_id);
create index on allocations (project_id);
create index on allocations (task_id);

create table wage_rates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  trade text not null,
  site_id uuid not null,
  daily numeric(18,2) not null check (daily >= 0),
  hour numeric(18,2) not null check (hour >= 0),
  from_date date not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on wage_rates (tenant_id, status, created_at desc);
create index on wage_rates (site_id);

create table advances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  worker_id uuid not null,
  kind text not null,
  amount numeric(18,2) not null check (amount >= 0),
  remaining numeric(18,2) not null check (remaining >= 0),
  doc_date date not null,
  note text,
  status text not null default 'Waiting' check (status in ('Approved', 'Waiting', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, worker_id) references workers (tenant_id, id)
);
create index on advances (tenant_id, status, created_at desc);
create index on advances (worker_id);

create table payrolls (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  period text not null,
  site_id uuid not null,
  workers numeric(18,4) not null check (workers >= 0),
  gross numeric(18,2) not null check (gross >= 0),
  overtime numeric(18,2) not null check (overtime >= 0),
  deductions numeric(18,2) not null check (deductions >= 0),
  net numeric(18,2) not null check (net >= 0),
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Paid', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on payrolls (tenant_id, status, created_at desc);
create index on payrolls (site_id);

create table payroll_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  run_id uuid not null,
  worker_id uuid not null,
  days numeric(18,4) not null check (days >= 0),
  gross numeric(18,2) not null check (gross >= 0),
  overtime numeric(18,2) not null check (overtime >= 0),
  deductions numeric(18,2) not null check (deductions >= 0),
  net numeric(18,2) not null check (net >= 0),
  status text not null default 'Waiting' check (status in ('Waiting', 'Paid')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, run_id) references payrolls (tenant_id, id),
  foreign key (tenant_id, worker_id) references workers (tenant_id, id)
);
create index on payroll_lines (tenant_id, status, created_at desc);
create index on payroll_lines (run_id);
create index on payroll_lines (worker_id);

create table contractors (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  trade text not null,
  contact text not null,
  phone text not null,
  city text not null,
  rating numeric(18,4) not null check (rating >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
create index on contractors (tenant_id, status, created_at desc);

create table compliance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  doc text not null,
  holder_id uuid not null,
  number text not null,
  from_date date not null,
  expires date not null,
  cover numeric(18,2) not null check (cover >= 0),
  status text not null default 'Valid' check (status in ('Valid', 'Expiring', 'Expired')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, holder_id) references contractors (tenant_id, id)
);
create index on compliance (tenant_id, status, created_at desc);
create index on compliance (holder_id);

create table agreements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  contractor_id uuid not null,
  scope text,
  from_date date not null,
  to_date date not null,
  retention numeric(6,2) not null check (retention >= 0),
  terms text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, contractor_id) references contractors (tenant_id, id)
);
create index on agreements (tenant_id, status, created_at desc);
create index on agreements (contractor_id);

create table work_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  work text not null,
  contractor_id uuid not null,
  project_id uuid not null,
  value numeric(18,2) not null check (value >= 0),
  start_date date not null,
  finish date not null,
  retention numeric(6,2) not null check (retention >= 0),
  done numeric(6,2) not null check (done >= 0),
  cost_code text,
  status text not null default 'In progress' check (status in ('In progress', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, contractor_id) references contractors (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on work_orders (tenant_id, status, created_at desc);
create index on work_orders (contractor_id);
create index on work_orders (project_id);

create table amendments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  order_id uuid not null,
  change text,
  amount numeric(18,2) not null,
  days numeric(18,4) not null check (days >= 0),
  reason text,
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, order_id) references work_orders (tenant_id, id)
);
create index on amendments (tenant_id, status, created_at desc);
create index on amendments (order_id);

create table work_order_items (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  item text not null,
  order_id uuid not null,
  unit text not null,
  qty numeric(18,4) not null check (qty >= 0),
  rate numeric(18,2) not null check (rate >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, order_id) references work_orders (tenant_id, id)
);
create index on work_order_items (tenant_id, created_at desc);
create index on work_order_items (order_id);

create table measurements (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  order_id uuid not null,
  contractor_id uuid not null,
  item text not null,
  place text not null,
  claimed numeric(18,4) not null check (claimed >= 0),
  accepted numeric(18,4) not null check (accepted >= 0),
  unit text not null,
  doc_date date not null,
  by_person text not null,
  order_item_id uuid,
  status text not null default 'Waiting' check (status in ('Approved', 'Waiting', 'Returned')),
  ra_bill_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, order_id) references work_orders (tenant_id, id),
  foreign key (tenant_id, contractor_id) references contractors (tenant_id, id),
  foreign key (tenant_id, order_item_id) references work_order_items (tenant_id, id)
);
create index on measurements (tenant_id, status, created_at desc);
create index on measurements (order_id);
create index on measurements (contractor_id);
create index on measurements (order_item_id);

create table ra_bills (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  order_id uuid not null,
  contractor_id uuid not null,
  doc_date date not null,
  work numeric(18,2) not null check (work >= 0),
  gst numeric(18,2) not null check (gst >= 0),
  retention numeric(18,2) not null check (retention >= 0),
  tds numeric(18,2) not null check (tds >= 0),
  recovery numeric(18,2) not null check (recovery >= 0),
  net numeric(18,2) not null check (net >= 0),
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Paid', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, order_id) references work_orders (tenant_id, id),
  foreign key (tenant_id, contractor_id) references contractors (tenant_id, id)
);
create index on ra_bills (tenant_id, status, created_at desc);
create index on ra_bills (order_id);
create index on ra_bills (contractor_id);

create table retentions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  order_id uuid not null,
  contractor_id uuid not null,
  kind text not null,
  held numeric(18,2) not null check (held >= 0),
  released numeric(18,2) not null check (released >= 0),
  due date not null,
  status text not null default 'Held' check (status in ('Held', 'Released')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, order_id) references work_orders (tenant_id, id),
  foreign key (tenant_id, contractor_id) references contractors (tenant_id, id)
);
create index on retentions (tenant_id, status, created_at desc);
create index on retentions (order_id);
create index on retentions (contractor_id);

create table materials (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  category text not null,
  spec text not null,
  unit text not null,
  rate numeric(18,2) not null check (rate >= 0),
  supplier text not null,
  reorder numeric(18,4) not null check (reorder >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
create index on materials (tenant_id, status, created_at desc);

create table categories (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  code text not null,
  ledger text not null,
  wastage numeric(6,2) not null check (wastage >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on categories (tenant_id, created_at desc);

create table conversions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  material_id uuid not null,
  from_value text not null,
  to_value text not null,
  factor numeric(18,4) not null check (factor >= 0),
  use_value text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, material_id) references materials (tenant_id, id)
);
create index on conversions (tenant_id, created_at desc);
create index on conversions (material_id);

create table stores (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  kind text not null,
  place text not null,
  keeper text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
create index on stores (tenant_id, status, created_at desc);

create table stock_moves (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  kind text not null,
  doc_date date not null,
  material_id uuid not null,
  store_id uuid not null,
  other text not null,
  qty numeric(18,4) not null,
  unit text not null,
  by_person text not null,
  reason text,
  to_store_id uuid,
  status text not null default 'Waiting' check (status in ('Posted', 'In transit', 'Waiting', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, material_id) references materials (tenant_id, id),
  foreign key (tenant_id, store_id) references stores (tenant_id, id),
  foreign key (tenant_id, to_store_id) references stores (tenant_id, id)
);
create index on stock_moves (tenant_id, status, created_at desc);
create index on stock_moves (material_id);
create index on stock_moves (store_id);
create index on stock_moves (to_store_id);

create table stock_counts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  store_id uuid not null,
  doc_date date not null,
  items numeric(18,4) not null check (items >= 0),
  differences numeric(18,4) not null check (differences >= 0),
  value numeric(18,2) not null,
  by_person text not null,
  status text not null default 'Planned' check (status in ('Planned', 'Approved', 'In progress', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, store_id) references stores (tenant_id, id)
);
create index on stock_counts (tenant_id, status, created_at desc);
create index on stock_counts (store_id);

create table batches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  code text not null,
  material_id uuid not null,
  store_id uuid not null,
  qty numeric(18,4) not null check (qty >= 0),
  made date not null,
  expires date not null,
  cert text not null,
  status text not null default 'Valid' check (status in ('Valid', 'Expiring', 'Expired')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, material_id) references materials (tenant_id, id),
  foreign key (tenant_id, store_id) references stores (tenant_id, id)
);
create index on batches (tenant_id, status, created_at desc);
create index on batches (material_id);
create index on batches (store_id);

create table requisitions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  material_id uuid not null,
  qty numeric(18,4) not null check (qty >= 0),
  unit text not null,
  project_id uuid,
  needed date not null,
  amount numeric(18,2) not null check (amount >= 0),
  code text not null,
  by_person text not null,
  reason text,
  status text not null default 'Waiting' check (status in ('Waiting', 'Approved', 'Ordered', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, material_id) references materials (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on requisitions (tenant_id, status, created_at desc);
create index on requisitions (material_id);
create index on requisitions (project_id);

create table suppliers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  category text not null,
  contact text not null,
  phone text not null,
  city text not null,
  rating numeric(18,4) not null check (rating >= 0),
  ontime numeric(6,2) not null check (ontime >= 0),
  verified text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
create index on suppliers (tenant_id, status, created_at desc);

create table listings (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references partners(id),
  name text not null,
  category text not null,
  spec text not null,
  price numeric(18,2) not null check (price >= 0),
  unit text not null,
  lead numeric(18,4) not null check (lead >= 0),
  area text not null,
  stock text not null,
  status text not null default 'Waiting' check (status in ('Listed', 'Waiting', 'Hidden', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);
create index on listings (partner_id, status, created_at desc);

create table rfqs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  item text not null,
  qty numeric(18,4) not null check (qty >= 0),
  unit text not null,
  place text not null,
  needed date not null,
  closes date not null,
  note text,
  project_id uuid,
  cost_code text,
  status text not null default 'Open' check (status in ('Open', 'Ordered', 'Closed')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on rfqs (tenant_id, status, created_at desc);
create index on rfqs (project_id);

create table quotations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  partner_id uuid not null references partners(id),
  number text not null,
  rfq_id uuid not null,
  rate numeric(18,2) not null check (rate >= 0),
  qty numeric(18,4) not null check (qty >= 0),
  freight numeric(18,2) not null check (freight >= 0),
  gst numeric(6,2) not null check (gst >= 0),
  arrives date not null,
  terms text not null,
  valid date not null,
  cert text not null,
  status text not null default 'Received' check (status in ('Received', 'Selected', 'Rejected')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, rfq_id) references rfqs (tenant_id, id)
);
create index on quotations (tenant_id, status, created_at desc);
create index on quotations (rfq_id);
create index on quotations (partner_id);

create table purchase_orders (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  item text not null,
  qty numeric(18,4) not null check (qty >= 0),
  unit text not null,
  supplier_id uuid not null,
  project_id uuid,
  amount numeric(18,2) not null check (amount >= 0),
  doc_date date not null,
  due date not null,
  received numeric(18,4) not null check (received >= 0),
  cost_code text,
  status text not null default 'New' check (status in ('Part received', 'Accepted', 'Delivered', 'Received', 'Dispatched', 'New', 'Declined')),
  quotation_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on purchase_orders (tenant_id, status, created_at desc);
create index on purchase_orders (supplier_id);
create index on purchase_orders (project_id);

create table goods_receipts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  order_id uuid not null,
  supplier_id uuid not null,
  doc_date date not null,
  vehicle text not null,
  ordered numeric(18,4) not null check (ordered >= 0),
  accepted numeric(18,4) not null check (accepted >= 0),
  rejected numeric(18,4) not null check (rejected >= 0),
  reason text,
  by_person text not null,
  status text not null default 'Posted' check (status in ('Posted')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, order_id) references purchase_orders (tenant_id, id),
  foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id)
);
create index on goods_receipts (tenant_id, status, created_at desc);
create index on goods_receipts (order_id);
create index on goods_receipts (supplier_id);

create table supplier_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  supplier_id uuid not null,
  order_id uuid not null,
  grn_id uuid,
  doc_date date not null,
  due date not null,
  qty numeric(18,4) not null check (qty >= 0),
  amount numeric(18,2) not null check (amount >= 0),
  status text not null default 'Waiting' check (status in ('Mismatch', 'Approved', 'Overdue', 'Returned', 'Paid', 'Waiting')),
  billed_amount numeric(18,2),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id),
  foreign key (tenant_id, order_id) references purchase_orders (tenant_id, id),
  foreign key (tenant_id, grn_id) references goods_receipts (tenant_id, id)
);
create index on supplier_invoices (tenant_id, status, created_at desc);
create index on supplier_invoices (supplier_id);
create index on supplier_invoices (order_id);
create index on supplier_invoices (grn_id);

create table disputes (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  order_id uuid not null,
  supplier_id uuid not null,
  kind text not null,
  qty numeric(18,4) not null check (qty >= 0),
  amount numeric(18,2) not null check (amount >= 0),
  detail text,
  raised date not null,
  status text not null default 'Open' check (status in ('Open', 'Escalated', 'Solution offered', 'Closed')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, order_id) references purchase_orders (tenant_id, id),
  foreign key (tenant_id, supplier_id) references suppliers (tenant_id, id)
);
create index on disputes (tenant_id, status, created_at desc);
create index on disputes (order_id);
create index on disputes (supplier_id);

create table accounts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  code text not null,
  name text not null,
  account_group text not null,
  type text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name)
);
create index on accounts (tenant_id, created_at desc);

create table vouchers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  kind text not null,
  doc_date date not null,
  party text not null,
  debit_id uuid not null,
  credit_id uuid not null,
  amount numeric(18,2) not null check (amount >= 0),
  project_id uuid,
  note text,
  status text not null default 'Draft' check (status in ('Posted', 'Waiting', 'Draft', 'Reversed', 'Returned')),
  source_type text,
  source_id uuid,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, debit_id) references accounts (tenant_id, id),
  foreign key (tenant_id, credit_id) references accounts (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on vouchers (tenant_id, status, created_at desc);
create index on vouchers (debit_id);
create index on vouchers (credit_id);
create index on vouchers (project_id);

create table periods (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  from_date date not null,
  to_date date not null,
  entries numeric(18,4) not null check (entries >= 0),
  open numeric(18,4) not null check (open >= 0),
  by_person text not null,
  status text not null default 'Open' check (status in ('Open', 'Closed')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on periods (tenant_id, status, created_at desc);

create table bills (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  party text not null,
  doc_date date not null,
  due date not null,
  amount numeric(18,2) not null check (amount >= 0),
  paid numeric(18,2) not null check (paid >= 0),
  project_id uuid,
  status text not null default 'Due' check (status in ('Due', 'Overdue', 'Paid')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on bills (tenant_id, status, created_at desc);
create index on bills (project_id);

create table client_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  client_id uuid not null,
  project_id uuid not null,
  what text not null,
  doc_date date not null,
  due date not null,
  amount numeric(18,2) not null check (amount >= 0),
  received numeric(18,2) not null check (received >= 0),
  status text not null default 'Due' check (status in ('Due', 'Paid', 'Overdue', 'Reminded')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, client_id) references clients (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on client_invoices (tenant_id, status, created_at desc);
create index on client_invoices (client_id);
create index on client_invoices (project_id);

create table banks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  bank text not null,
  ends text not null,
  kind text not null,
  book numeric(18,2) not null check (book >= 0),
  bankbal numeric(18,2) not null check (bankbal >= 0),
  matched date not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on banks (tenant_id, status, created_at desc);

create table bank_lines (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  doc_date date not null,
  text text not null,
  money_out numeric(18,2) not null check (money_out >= 0),
  money_in numeric(18,2) not null check (money_in >= 0),
  match text not null,
  status text not null default 'Unmatched' check (status in ('Suggested', 'Matched', 'Unmatched')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on bank_lines (tenant_id, status, created_at desc);

create table tax_entries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  doc_date date not null,
  party text not null,
  kind text not null,
  taxable numeric(18,2) not null check (taxable >= 0),
  rate numeric(6,2) not null check (rate >= 0),
  tax numeric(18,2) not null check (tax >= 0),
  side text not null,
  status text not null default 'To file' check (status in ('To file', 'Filed')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on tax_entries (tenant_id, status, created_at desc);

create table billing_plan (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  project_id uuid not null,
  share numeric(6,2) not null check (share >= 0),
  amount numeric(18,2) not null check (amount >= 0),
  expected date not null,
  invoice text not null,
  status text not null default 'Planned' check (status in ('Paid', 'Billed', 'Planned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on billing_plan (tenant_id, status, created_at desc);
create index on billing_plan (project_id);

create table measurement_book (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  item text not null,
  place text not null,
  length numeric(18,4) not null check (length >= 0),
  width numeric(18,4) not null check (width >= 0),
  less numeric(18,4) not null check (less >= 0),
  qty numeric(18,4) not null check (qty >= 0),
  unit text not null,
  doc_date date not null,
  by_person text not null,
  status text not null default 'Waiting' check (status in ('Approved', 'Waiting', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number)
);
create index on measurement_book (tenant_id, status, created_at desc);

create table equipment (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  code text not null,
  name text not null,
  kind text not null,
  own text not null,
  site_id uuid not null,
  operator text not null,
  serial text not null,
  hours numeric(18,4) not null check (hours >= 0),
  use_value numeric(6,2) not null check (use_value >= 0),
  service date not null,
  status text not null default 'Working' check (status in ('Working', 'Breakdown')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, code),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on equipment (tenant_id, status, created_at desc);
create index on equipment (site_id);

create table machine_moves (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  machine_id uuid not null,
  site_id uuid not null,
  from_date date not null,
  to_date date not null,
  cost numeric(18,2) not null check (cost >= 0),
  by_person text not null,
  status text not null default 'Planned' check (status in ('Active', 'Planned', 'Inactive', 'In progress', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, machine_id) references equipment (tenant_id, id),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on machine_moves (tenant_id, status, created_at desc);
create index on machine_moves (machine_id);
create index on machine_moves (site_id);

create table meter_logs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  machine_id uuid not null,
  doc_date date not null,
  start_value numeric(18,4) not null check (start_value >= 0),
  end_value numeric(18,4) not null check (end_value >= 0),
  hours numeric(18,4) not null check (hours >= 0),
  fuel numeric(18,4) not null check (fuel >= 0),
  idle numeric(18,4) not null check (idle >= 0),
  by_person text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, machine_id) references equipment (tenant_id, id)
);
create index on meter_logs (tenant_id, created_at desc);
create index on meter_logs (machine_id);

create table maintenance (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  machine_id uuid not null,
  job text,
  due date not null,
  every numeric(18,4) not null check (every >= 0),
  cost numeric(18,2) not null check (cost >= 0),
  by_person text not null,
  status text not null default 'Planned' check (status in ('Planned', 'Done', 'In progress')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, machine_id) references equipment (tenant_id, id)
);
create index on maintenance (tenant_id, status, created_at desc);
create index on maintenance (machine_id);

create table breakdowns (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  machine_id uuid not null,
  on_date date not null,
  fault text,
  down numeric(18,4) not null check (down >= 0),
  parts numeric(18,2) not null check (parts >= 0),
  by_person text not null,
  status text not null default 'In progress' check (status in ('In progress', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, machine_id) references equipment (tenant_id, id)
);
create index on breakdowns (tenant_id, status, created_at desc);
create index on breakdowns (machine_id);

create table rental_contracts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  machine_id uuid not null,
  owner text not null,
  from_date date not null,
  to_date date not null,
  rate numeric(18,2) not null check (rate >= 0),
  deposit numeric(18,2) not null check (deposit >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, machine_id) references equipment (tenant_id, id)
);
create index on rental_contracts (tenant_id, status, created_at desc);
create index on rental_contracts (machine_id);

create table inspection_plans (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  activity text not null,
  checks numeric(18,4) not null check (checks >= 0),
  hold numeric(18,4) not null check (hold >= 0),
  by_person text not null,
  standard text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on inspection_plans (tenant_id, status, created_at desc);

create table checklist_questions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  text text not null,
  list text not null,
  answer text not null,
  photo text not null,
  must text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on checklist_questions (tenant_id, created_at desc);

create table inspections (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  what text not null,
  plan text not null,
  project_id uuid not null,
  place text not null,
  asked date not null,
  by_person text not null,
  passed numeric(18,4) not null check (passed >= 0),
  total numeric(18,4) not null check (total >= 0),
  note text,
  status text not null default 'Requested' check (status in ('Requested', 'Conditional', 'Passed', 'Failed')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on inspections (tenant_id, status, created_at desc);
create index on inspections (project_id);

create table non_conformances (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  title text not null,
  project_id uuid not null,
  place text not null,
  found date not null,
  owner text not null,
  due date not null,
  cause text,
  fix text,
  repeat text not null,
  status text not null default 'Open' check (status in ('Open', 'In progress', 'Closed', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on non_conformances (tenant_id, status, created_at desc);
create index on non_conformances (project_id);

create table safety_checks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  list text not null,
  site_id uuid not null,
  doc_date date not null,
  by_person text not null,
  ok numeric(18,4) not null check (ok >= 0),
  total numeric(18,4) not null check (total >= 0),
  note text,
  status text not null default 'Open' check (status in ('Open', 'Closed', 'In progress', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on safety_checks (tenant_id, status, created_at desc);
create index on safety_checks (site_id);

create table work_permits (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  work text not null,
  kind text not null,
  site_id uuid not null,
  from_date date not null,
  to_date date not null,
  holder text not null,
  limits text,
  status text not null default 'Waiting' check (status in ('Approved', 'Waiting', 'Closed', 'Returned', 'Open', 'In progress', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on work_permits (tenant_id, status, created_at desc);
create index on work_permits (site_id);

create table toolbox_talks (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  topic text not null,
  site_id uuid not null,
  doc_date date not null,
  by_person text not null,
  people numeric(18,4) not null check (people >= 0),
  language text not null,
  points text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on toolbox_talks (tenant_id, created_at desc);
create index on toolbox_talks (site_id);

create table trainings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  course text not null,
  person text not null,
  doc_date date not null,
  expires date not null,
  trainer text not null,
  score numeric(6,2) not null check (score >= 0),
  status text not null default 'Valid' check (status in ('Valid', 'Expiring', 'Expired')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on trainings (tenant_id, status, created_at desc);

create table incidents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  title text not null,
  kind text not null,
  site_id uuid not null,
  place text not null,
  on_date date not null,
  hurt numeric(18,4) not null check (hurt >= 0),
  cause text,
  action text,
  owner text not null,
  status text not null default 'Open' check (status in ('Open', 'Closed', 'In progress', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on incidents (tenant_id, status, created_at desc);
create index on incidents (site_id);

create table ppe_observations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  item text not null,
  site_id uuid not null,
  zone text not null,
  doc_date date not null,
  seen numeric(18,4) not null check (seen >= 0),
  missing numeric(18,4) not null check (missing >= 0),
  source text not null,
  action text,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on ppe_observations (tenant_id, created_at desc);
create index on ppe_observations (site_id);

create table documents (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  kind text not null,
  project_id uuid not null,
  rev text not null,
  by_person text not null,
  doc_date date not null,
  size text not null,
  access text not null,
  status text not null default 'Waiting' check (status in ('Approved', 'Waiting', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on documents (tenant_id, status, created_at desc);
create index on documents (project_id);

create table drawings (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  title text not null,
  discipline text not null,
  project_id uuid not null,
  rev text not null,
  doc_date date not null,
  by_person text not null,
  change text,
  client_visible boolean not null default false,
  status text not null default 'Waiting' check (status in ('Waiting', 'Superseded', 'Current', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on drawings (tenant_id, status, created_at desc);
create index on drawings (project_id);

create table transmittals (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  to_value text not null,
  items text not null,
  purpose text not null,
  sent date not null,
  reply date not null,
  status text not null default 'Waiting' check (status in ('Waiting', 'Received')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number)
);
create index on transmittals (tenant_id, status, created_at desc);

create table document_downloads (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  file text not null,
  person text not null,
  company text not null,
  on_date date not null,
  how text not null,
  device text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on document_downloads (tenant_id, created_at desc);

create table report_schedules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  to_value text not null,
  every text not null,
  at_place text not null,
  format text not null,
  last date not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on report_schedules (tenant_id, status, created_at desc);

create table cameras (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  site_id uuid not null,
  view text not null,
  kind text not null,
  zone text not null,
  hours text not null,
  seen date not null,
  status text not null default 'Online' check (status in ('Online', 'Offline', 'Paused')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, name),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on cameras (tenant_id, status, created_at desc);
create index on cameras (site_id);

create table zones (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  site_id uuid not null,
  camera_id uuid not null,
  rule text not null,
  people numeric(18,4) not null check (people >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, site_id) references sites (tenant_id, id),
  foreign key (tenant_id, camera_id) references cameras (tenant_id, id)
);
create index on zones (tenant_id, status, created_at desc);
create index on zones (site_id);
create index on zones (camera_id);

create table watch_times (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  camera_id uuid not null,
  days text not null,
  from_value text not null,
  to_value text not null,
  mode text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, camera_id) references cameras (tenant_id, id)
);
create index on watch_times (tenant_id, status, created_at desc);
create index on watch_times (camera_id);

create table detection_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  looks text not null,
  zones text not null,
  level numeric(6,2) not null check (level >= 0),
  repeat numeric(18,4) not null check (repeat >= 0),
  to_value text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on detection_rules (tenant_id, status, created_at desc);

create table alerts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  title text not null,
  camera_id uuid not null,
  zone text not null,
  rule text not null,
  time text not null,
  doc_date date not null,
  confidence numeric(6,2) not null check (confidence >= 0),
  model text not null,
  reviewer text not null,
  status text not null default 'New' check (status in ('New', 'Dismissed', 'Confirmed', 'Escalated')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, camera_id) references cameras (tenant_id, id)
);
create index on alerts (tenant_id, status, created_at desc);
create index on alerts (camera_id);

create table ai_actions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  action text,
  alert text not null,
  who text not null,
  due date not null,
  site_id uuid not null,
  status text not null default 'Open' check (status in ('In progress', 'Open', 'Done', 'Closed')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, site_id) references sites (tenant_id, id)
);
create index on ai_actions (tenant_id, status, created_at desc);
create index on ai_actions (site_id);

create table drone_flights (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  project_id uuid not null,
  doc_date date not null,
  pilot text not null,
  photos numeric(18,4) not null check (photos >= 0),
  area numeric(18,4) not null check (area >= 0),
  permit text not null,
  status text not null default 'Planned' check (status in ('Ready', 'Planned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, project_id) references projects (tenant_id, id)
);
create index on drone_flights (tenant_id, status, created_at desc);
create index on drone_flights (project_id);

create table ai_models (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  looks text not null,
  precision numeric(6,2) not null check (precision >= 0),
  missed numeric(6,2) not null check (missed >= 0),
  false_alerts numeric(6,2) not null check (false_alerts >= 0),
  samples numeric(18,4) not null check (samples >= 0),
  since date not null,
  status text not null default 'Active' check (status in ('Active', 'On trial', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on ai_models (tenant_id, status, created_at desc);

create table workflows (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  applies text not null,
  limit_value numeric(18,2) not null check (limit_value >= 0),
  late numeric(18,4) not null check (late >= 0),
  running numeric(18,4) not null check (running >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on workflows (tenant_id, status, created_at desc);

create table notify_rules (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  event text not null,
  who text not null,
  app text not null,
  email text not null,
  push text not null,
  must text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on notify_rules (tenant_id, status, created_at desc);

create table integrations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  use_value text not null,
  provider text not null,
  last date not null,
  errors numeric(18,4) not null check (errors >= 0),
  status text not null default 'Not connected' check (status in ('Not connected', 'Requested')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on integrations (tenant_id, status, created_at desc);

create table plan_invoices (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  plan text not null,
  period text not null,
  doc_date date not null,
  amount numeric(18,2) not null check (amount >= 0),
  method text not null,
  status text not null default 'Failed' check (status in ('Paid', 'Failed')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);
create index on plan_invoices (tenant_id, status, created_at desc);

create table legal_entities (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  kind text not null,
  state text not null,
  tax text not null,
  projects numeric(18,4) not null check (projects >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on legal_entities (tenant_id, status, created_at desc);

create table branches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  city text not null,
  head text not null,
  projects numeric(18,4) not null check (projects >= 0),
  staff numeric(18,4) not null check (staff >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on branches (tenant_id, status, created_at desc);

create table departments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  name text not null,
  code text not null,
  head text not null,
  people numeric(18,4) not null check (people >= 0),
  budget numeric(18,2) not null check (budget >= 0),
  spent numeric(18,2) not null check (spent >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on departments (tenant_id, status, created_at desc);

create table units (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  symbol text not null,
  name text not null,
  measures text not null,
  base_value numeric(18,4) not null check (base_value >= 0),
  decimals numeric(18,4) not null check (decimals >= 0),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id)
);
create index on units (tenant_id, created_at desc);

create table messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  client_id uuid,
  contractor_id uuid,
  sender text,
  body text not null,
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, client_id) references clients (tenant_id, id),
  foreign key (tenant_id, contractor_id) references contractors (tenant_id, id)
);
create index on messages (tenant_id, created_at desc);
create index on messages (client_id);
create index on messages (contractor_id);

create table tickets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid references tenants(id),
  partner_id uuid references partners(id),
  check (tenant_id is not null or partner_id is not null),
  number text not null,
  subject text not null,
  area text not null,
  raised date not null,
  priority text not null,
  owner text not null,
  detail text,
  status text not null default 'Open' check (status in ('Open', 'In progress', 'Closed', 'Done')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);
create index on tickets (tenant_id, status, created_at desc);

create table progress (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  order_id uuid not null,
  place text not null,
  doc_date date not null,
  qty numeric(18,4) not null check (qty >= 0),
  unit text not null,
  people numeric(18,4) not null check (people >= 0),
  note text,
  status text not null default 'Sent' check (status in ('Sent', 'Accepted')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, order_id) references work_orders (tenant_id, id)
);
create index on progress (tenant_id, status, created_at desc);
create index on progress (order_id);

create table partner_workers (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references partners(id),
  name text not null,
  trade text not null,
  site text not null,
  wage numeric(18,2) not null check (wage >= 0),
  today text not null,
  insured text not null,
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);
create index on partner_workers (partner_id, status, created_at desc);

create table dispatches (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  order_id uuid not null,
  load text not null,
  vehicle text not null,
  driver text not null,
  leaves date not null,
  eta text not null,
  remaining numeric(18,4) not null check (remaining >= 0),
  status text not null default 'Ready to load' check (status in ('Ready to load', 'On the way', 'Delivered', 'Accepted')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  unique (tenant_id, number),
  foreign key (tenant_id, order_id) references purchase_orders (tenant_id, id)
);
create index on dispatches (tenant_id, status, created_at desc);
create index on dispatches (order_id);

create table delivery_proofs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  load_id uuid not null,
  order_id uuid not null,
  signed text not null,
  doc_date date not null,
  time text not null,
  photos numeric(18,4) not null check (photos >= 0),
  note text,
  status text not null default 'Waiting' check (status in ('Waiting', 'Accepted')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, load_id) references dispatches (tenant_id, id),
  foreign key (tenant_id, order_id) references purchase_orders (tenant_id, id)
);
create index on delivery_proofs (tenant_id, status, created_at desc);
create index on delivery_proofs (load_id);
create index on delivery_proofs (order_id);

create table reviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  order_id uuid not null,
  stars numeric(18,4) not null check (stars >= 0),
  text text,
  doc_date date not null,
  reply text,
  status text not null default 'Published' check (status in ('Published', 'Reported')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id),
  unique (tenant_id, id),
  foreign key (tenant_id, order_id) references purchase_orders (tenant_id, id)
);
create index on reviews (tenant_id, status, created_at desc);
create index on reviews (order_id);

create table subscriptions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  plan text not null,
  cycle text not null,
  price numeric(18,2) not null check (price >= 0),
  start_date date not null,
  renews date not null,
  auto text not null,
  status text not null default 'Active' check (status in ('Active', 'Payment failed', 'Cancelled')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);
create index on subscriptions (tenant_id, status, created_at desc);

create table verifications (
  id uuid primary key default gen_random_uuid(),
  partner_id uuid not null references partners(id),
  category text not null,
  city text not null,
  sent date not null,
  gst text not null,
  pan text not null,
  bank text not null,
  address text not null,
  licence text not null,
  status text not null default 'Waiting' check (status in ('Waiting', 'Verified', 'Documents needed', 'Rejected')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);
create index on verifications (partner_id, status, created_at desc);

create table market_categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  parent text not null,
  fee numeric(6,2) not null check (fee >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table commissions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null,
  model text not null,
  fee numeric(6,2) not null check (fee >= 0),
  least numeric(18,2) not null check (least >= 0),
  from_date date not null,
  earned numeric(18,2) not null check (earned >= 0),
  status text not null default 'Active' check (status in ('Active', 'Inactive')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table ai_features (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  plan text not null,
  companies numeric(18,4) not null check (companies >= 0),
  limit_value numeric(18,4) not null check (limit_value >= 0),
  used numeric(6,2) not null check (used >= 0),
  status text not null default 'Off' check (status in ('On', 'On trial', 'Off')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table platform_integrations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  use_value text not null,
  provider text not null,
  companies numeric(18,4) not null check (companies >= 0),
  errors numeric(18,4) not null check (errors >= 0),
  status text not null default 'Not connected' check (status in ('Not connected', 'Requested')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  to_value text not null,
  doc_date date not null,
  channel text not null,
  read numeric(6,2) not null check (read >= 0),
  text text,
  status text not null default 'Scheduled' check (status in ('Scheduled', 'Sent', 'Cancelled')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table backups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null,
  doc_date date not null,
  size text not null,
  took numeric(18,4) not null check (took >= 0),
  tested text not null,
  status text not null default 'Ready' check (status in ('Ready', 'Testing')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);

create table data_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id),
  number text not null,
  kind text not null,
  asked date not null,
  due date not null,
  by_person text not null,
  note text,
  status text not null default 'Waiting' check (status in ('In progress', 'Waiting', 'Done', 'Approved', 'Returned')),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  created_by uuid references users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid references users(id)
);
create index on data_requests (tenant_id, status, created_at desc);
