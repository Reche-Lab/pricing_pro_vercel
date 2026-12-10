alter table tenants
  add column if not exists company_state_register text
    check (company_state_register is null or char_length(company_state_register) between 2 and 30);

alter table commerce_olist_orders
  add column if not exists invoice_key text
    check (invoice_key is null or invoice_key ~ '^[0-9]{44}$');
