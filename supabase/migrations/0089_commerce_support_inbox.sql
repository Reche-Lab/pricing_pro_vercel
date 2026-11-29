insert into permissions(key,description) values('commerce:support:manage','Consultar e atender solicitações de ajuda dos clientes da loja') on conflict(key) do nothing;
insert into role_permissions(role_id,permission_id)
select r.id,p.id from roles r cross join permissions p where p.key='commerce:support:manage' and r.key in ('owner','admin','manager','sales','support') on conflict do nothing;

create table commerce_support_tickets (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references commerce_stores(tenant_id) on delete cascade,
  reference text not null,
  request_id uuid not null,
  request_hash text not null,
  session_id uuid references commerce_sessions(id) on delete set null,
  customer_id uuid references commerce_customers(id) on delete set null,
  order_id uuid references commerce_orders(id) on delete set null,
  conversation_id uuid references commerce_assistant_conversations(id) on delete set null,
  payload_encrypted text not null,
  context jsonb not null default '{}',
  consent_version text not null default '2026-11-28',
  consent_at timestamptz not null default now(),
  status text not null default 'new' check(status in ('new','in_progress','resolved')),
  assigned_to uuid references app_users(id) on delete set null,
  version integer not null default 1 check(version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique(tenant_id,id), unique(tenant_id,reference), unique(tenant_id,request_id),
  check((status='resolved')=(resolved_at is not null))
);
create index commerce_support_status on commerce_support_tickets(tenant_id,status,created_at desc,id);
create table commerce_support_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  ticket_id uuid not null,
  actor_id uuid references app_users(id) on delete set null,
  status text not null check(status in ('new','in_progress','resolved')),
  assigned_to uuid references app_users(id) on delete set null,
  note_encrypted text,
  created_at timestamptz not null default now(),
  foreign key(tenant_id,ticket_id) references commerce_support_tickets(tenant_id,id) on delete cascade
);
create index commerce_support_history on commerce_support_events(tenant_id,ticket_id,created_at,id);
alter table commerce_support_tickets enable row level security;
alter table commerce_support_events enable row level security;
revoke all on commerce_support_tickets,commerce_support_events from public,anon,authenticated;
