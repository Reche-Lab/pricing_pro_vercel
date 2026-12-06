create table commerce_nfc_projects (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references commerce_stores(tenant_id) on delete cascade,
  customer_id uuid not null references commerce_customers(id) on delete cascade,
  code text not null unique check(code ~ '^[A-Za-z0-9_-]{16}$'),
  public_url text not null check(public_url like 'https://%'),
  draft jsonb not null,
  published jsonb,
  draft_hash text not null,
  published_hash text,
  version integer not null default 1 check(version>0),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(tenant_id,id),
  foreign key(tenant_id,customer_id) references commerce_customers(tenant_id,id) on delete cascade
);
create index commerce_nfc_owner on commerce_nfc_projects(tenant_id,customer_id,updated_at desc);
create table commerce_nfc_images (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  project_id uuid not null,
  bytes bytea not null check(octet_length(bytes)>0 and octet_length(bytes)<=262144),
  created_at timestamptz not null default now(),
  foreign key(tenant_id,project_id) references commerce_nfc_projects(tenant_id,id) on delete cascade
);
alter table commerce_nfc_projects enable row level security;
alter table commerce_nfc_images enable row level security;
revoke all on commerce_nfc_projects,commerce_nfc_images from public,anon,authenticated;
