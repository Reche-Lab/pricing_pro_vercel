create table melhor_envio_connection_health (
  tenant_id uuid primary key references tenants(id) on delete cascade,
  connection_id uuid not null unique references integration_connections(id) on delete cascade,
  state text not null default 'unknown' check (state in ('unknown','connected','reconnect_required','temporarily_unavailable','permission_required','configuration_required')),
  checked_at timestamptz,
  last_success_at timestamptz,
  access_expires_at timestamptz,
  next_check_at timestamptz not null default now(),
  failure_code text,
  credential_fingerprint text,
  http_status integer,
  incident_id uuid,
  email_alerts boolean not null default false,
  updated_at timestamptz not null default now()
);
create index melhor_envio_health_due on melhor_envio_connection_health(next_check_at);

create table integration_health_leases (
  lock_key text primary key,
  token uuid not null,
  expires_at timestamptz not null
);

create table melhor_envio_health_emails (
  tenant_id uuid not null references tenants(id) on delete cascade,
  incident_id uuid not null,
  user_id uuid not null references app_users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending','sending','sent','skipped','failed')),
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  claim_token uuid,
  claim_expires_at timestamptz,
  sent_at timestamptz,
  primary key (tenant_id,incident_id,user_id)
);

alter table melhor_envio_connection_health enable row level security;
alter table integration_health_leases enable row level security;
alter table melhor_envio_health_emails enable row level security;
revoke all on melhor_envio_connection_health,integration_health_leases,melhor_envio_health_emails from public,anon,authenticated;
