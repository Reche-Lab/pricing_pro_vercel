begin;

create table commerce_customer_feedback (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references commerce_stores(tenant_id) on delete cascade,
  request_id uuid not null,
  request_hash text not null,
  session_id uuid references commerce_sessions(id) on delete set null,
  customer_id uuid references commerce_customers(id) on delete set null,
  order_id uuid references commerce_orders(id) on delete set null,
  quote_id uuid references commerce_buyer_quotes(id) on delete set null,
  journey text not null check(journey in ('general','order','quote')),
  page text not null check(page in ('home','catalog','product','cart','checkout','quote','order','account','artworks','studio','other')),
  experience text not null check(experience in ('easy','mixed','difficult')),
  source text check(source in ('google','advertisement','social','referral','returning','other','unknown')),
  topics text[] not null default '{}' check(cardinality(topics)<=8 and topics <@ array['product','artwork','kit','pricing','shipping','payment','quote','other']::text[]),
  comment_encrypted text,
  status text not null default 'new' check(status in ('new','in_progress','resolved')),
  assigned_to uuid references app_users(id) on delete set null,
  version integer not null default 1 check(version>0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique(tenant_id,id), unique(tenant_id,request_id),
  check((status='resolved')=(resolved_at is not null)),
  check(experience<>'easy' or cardinality(topics)=0)
);
create unique index commerce_feedback_order_once on commerce_customer_feedback(tenant_id,order_id) where order_id is not null;
create unique index commerce_feedback_quote_once on commerce_customer_feedback(tenant_id,quote_id) where quote_id is not null;
create index commerce_feedback_inbox on commerce_customer_feedback(tenant_id,created_at desc,id);
create index commerce_feedback_buyer on commerce_customer_feedback(tenant_id,customer_id,created_at) where customer_id is not null;
create index commerce_feedback_session on commerce_customer_feedback(tenant_id,session_id,created_at) where session_id is not null;

create table commerce_customer_feedback_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  feedback_id uuid not null,
  actor_id uuid references app_users(id) on delete set null,
  status text not null check(status in ('new','in_progress','resolved')),
  assigned_to uuid references app_users(id) on delete set null,
  note_encrypted text,
  created_at timestamptz not null default now(),
  foreign key(tenant_id,feedback_id) references commerce_customer_feedback(tenant_id,id) on delete cascade
);
create index commerce_feedback_events_history on commerce_customer_feedback_events(tenant_id,feedback_id,created_at,id);
alter table commerce_customer_feedback enable row level security;
alter table commerce_customer_feedback_events enable row level security;
revoke all on commerce_customer_feedback,commerce_customer_feedback_events from public,anon,authenticated;

commit;
