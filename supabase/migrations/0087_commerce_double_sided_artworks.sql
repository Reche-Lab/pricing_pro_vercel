alter table commerce_artwork_proofs
  add column if not exists side text not null default 'front'
    check (side in ('front', 'back'));

alter table commerce_artwork_proofs
  drop constraint commerce_artwork_proofs_pkey;

alter table commerce_artwork_proofs
  add primary key (tenant_id, order_id, line_id, side);
