-- Atomic campaign kit additions: a retried request must not add another kit.
create table commerce_library_cart_requests (
  tenant_id uuid not null,
  session_id uuid not null,
  request_id uuid not null,
  request_hash text not null check(length(request_hash)=64),
  result jsonb not null check(jsonb_typeof(result)='object'),
  created_at timestamptz not null default now(),
  primary key(tenant_id,session_id,request_id),
  foreign key(tenant_id,session_id) references commerce_sessions(tenant_id,id) on delete cascade
);
alter table commerce_library_cart_requests enable row level security;
revoke all on commerce_library_cart_requests from public,anon,authenticated;
