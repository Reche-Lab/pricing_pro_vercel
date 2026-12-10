import { withTenantContext } from "@/lib/db/client";
import type { PixKeyType } from "@/domain/payments/pix";
import type { ProductionSettings } from "@/domain/shipping/production-lead-time";

export type TenantShippingProfile = {
  production_settings?: ProductionSettings;
  id: string;
  name: string;
  slug: string;
  logo_url: string | null;
  company_phone: string | null;
  company_site: string | null;
  company_document: string | null;
  company_state_register?: string | null;
  postal_code: string | null;
  address_line: string | null;
  address_number: string | null;
  address_complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null;
  pix_key_type?: PixKeyType | null;
  pix_key?: string | null;
  pix_beneficiary_name?: string | null;
};

export type UpdateTenantShippingProfileInput = {
  productionSettings?: ProductionSettings;
  name?: string | null;
  logoUrl?: string | null;
  companyPhone?: string | null;
  companySite?: string | null;
  companyDocument?: string | null;
  companyStateRegister?: string | null;
  postalCode?: string | null;
  addressLine?: string | null;
  addressNumber?: string | null;
  addressComplement?: string | null;
  district?: string | null;
  city?: string | null;
  state?: string | null;
  pixKeyType?: PixKeyType | null;
  pixKey?: string | null;
  pixBeneficiaryName?: string | null;
};

export async function getTenantShippingProfile(
  userId: string,
  tenantId: string
): Promise<TenantShippingProfile | null> {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query<TenantShippingProfile>(
      `
        select
          id,
          name,
          slug,
          logo_url,
          company_phone,
          company_site,
          company_document,
          company_state_register,
          postal_code,
          address_line,
          address_number,
          address_complement,
          district,
          city,
          state,
          pix_key_type,
          pix_key,
          pix_beneficiary_name,
          production_settings
        from tenants
        where id = $1
        limit 1
      `,
      [tenantId]
    );

    return result.rows[0] ?? null;
  });
}

export async function updateTenantShippingProfile(
  userId: string,
  tenantId: string,
  input: UpdateTenantShippingProfileInput
): Promise<TenantShippingProfile> {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query<TenantShippingProfile>(
      `
        update tenants
        set name = coalesce($2, name),
            logo_url = $3,
            company_phone = $4,
            company_site = $5,
            company_document = $6,
            postal_code = $7,
            address_line = $8,
            address_number = $9,
            address_complement = $10,
            district = $11,
            city = $12,
            state = $13,
            pix_key_type = $14,
            pix_key = $15,
            pix_beneficiary_name = $16,
            production_settings = coalesce($17::jsonb, production_settings),
            company_state_register = case when $19::boolean then $18::text else company_state_register end,
            updated_at = now()
        where id = $1
        returning
          id,
          name,
          slug,
          logo_url,
          company_phone,
          company_site,
          company_document,
          company_state_register,
          postal_code,
          address_line,
          address_number,
          address_complement,
          district,
          city,
          state,
          pix_key_type,
          pix_key,
          pix_beneficiary_name,
          production_settings
      `,
      [
        tenantId,
        clean(input.name),
        clean(input.logoUrl),
        clean(input.companyPhone),
        clean(input.companySite),
        clean(input.companyDocument),
        clean(input.postalCode),
        clean(input.addressLine),
        clean(input.addressNumber),
        clean(input.addressComplement),
        clean(input.district),
        clean(input.city),
        clean(input.state)?.toUpperCase() ?? null,
        input.pixKeyType ?? null,
        clean(input.pixKey),
        clean(input.pixBeneficiaryName),
        input.productionSettings ? JSON.stringify(input.productionSettings) : null,
        clean(input.companyStateRegister),
        input.companyStateRegister !== undefined
      ]
    );

    if (!result.rows[0]) throw new Error("Tenant not found.");

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id)
        values ($1, $2, 'tenant_settings.update', 'tenant', $1)
      `,
      [tenantId, userId]
    );

    return result.rows[0];
  });
}

function clean(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}
