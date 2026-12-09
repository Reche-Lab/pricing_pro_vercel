import type { StoreSettings } from "@/domain/commerce/schemas";

export function commerceSettingsForStorage(settings: StoreSettings) {
  const stored = { ...settings };
  delete stored.seller;
  delete stored.nfcPolicy;
  return stored;
}

// Fixed SQL aliases only. Whitelist public fields; never serialize the tenant row.
export const TENANT_SELLER_JSON = `jsonb_build_object(
  'companyName',coalesce(t.name,''),'document',coalesce(t.company_document,''),'phone',coalesce(t.company_phone,''),
  'address',jsonb_build_object('street',coalesce(t.address_line,''),'number',coalesce(t.address_number,''),
    'complement',coalesce(t.address_complement,''),'district',coalesce(t.district,''),'city',coalesce(t.city,''),
    'state',coalesce(t.state,''),'postalCode',coalesce(t.postal_code,'')))`;

export const PUBLIC_TENANT_SELLER_JSON = `case when s.settings->'publishSellerIdentity'='true'::jsonb
  or (not (s.settings ? 'publishSellerIdentity') and t.slug='ground-shop') then ${TENANT_SELLER_JSON} else null end`;
