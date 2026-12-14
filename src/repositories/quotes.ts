import { createHash, randomBytes, randomInt } from "crypto";
import { countsTowardIndependentArtworkLimit } from "@/domain/artwork/versions";
import { calculatePlatformCosts, calculateQuote, normalizePricingCurvePoints, roundMoney } from "@/domain/pricing/pricing";
import {
  calculateCompositeQuote,
  type CompositeQuoteCalculation,
  type CompositePricingRule,
  type CompositeQuoteInputItem
} from "@/domain/quotes/composite-pricing";
import { canTransitionQuoteStatus, createQuoteCalculationSnapshot, isQuoteAdministrativeEditingOpen } from "@/domain/quotes/quotes";
import { calculateQuoteDiscount, type QuoteDiscountType } from "@/domain/quotes/discount";
import { validateQuoteItemEdit } from "@/domain/quotes/item-edit";
import { quoteShippingAmountNotes, quoteShippingEditBlock, QuoteShippingError } from "@/domain/quotes/shipping";
import {
  hashPublicQuoteOtp,
  maskPublicEmail,
  maskPublicPhone,
  PUBLIC_QUOTE_LINK_VALID_DAYS,
  PUBLIC_QUOTE_OTP_VALID_MINUTES,
  verifyPublicQuoteOtp
} from "@/domain/quotes/public-security";
import type { QuoteStatus } from "@/domain/quotes/types";
import type { PricingCurve, PricingCurveMode } from "@/domain/pricing/types";
import { buildPixPaymentSnapshot, type PixKeyType, type PixPaymentSnapshot } from "@/domain/payments/pix";
import { getPool, withTenantContext } from "@/lib/db/client";
import { decryptTenantSecret, encryptTenantSecret } from "@/lib/crypto/secrets";
import type { QuotePaymentTermInput } from "@/repositories/olist-payment-options";
import type pg from "pg";
import type { ProductionSettings } from "@/domain/shipping/production-lead-time";

export type QuoteRow = {
  id: string;
  customer_name: string | null;
  status: string;
  grand_total: string;
  margin_percent: string;
  created_at: string;
};

export type QuoteDetail = {
  id: string;
  status: QuoteStatus;
  valid_until: string | null;
  subtotal: string;
  shipping_total: string;
  delivery_method?: "delivery" | "pickup";
  shipping_olist_sync_pending?: boolean;
  discount_total: string;
  discount_type?: QuoteDiscountType;
  discount_value?: string;
  discount_reason?: string | null;
  grand_total: string;
  margin_amount: string;
  margin_percent: string;
  notes: string | null;
  created_at: string;
  customer_id: string | null;
  customer_name: string | null;
  customer_document: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_postal_code: string | null;
  customer_address_line: string | null;
  customer_address_number: string | null;
  customer_address_complement: string | null;
  customer_district: string | null;
  customer_city: string | null;
  customer_state: string | null;
  customer_external_olist_id: string | null;
  delivery_attention_to?: string | null;
  external_crm_id: string | null;
  external_crm_task_id?: string | null;
  external_crm_task_created_at?: string | null;
  external_crm_task_response?: Record<string, unknown> | null;
  external_olist_order_id?: string | null;
  external_olist_invoice_id?: string | null;
  external_olist_invoice_number?: string | null;
  external_olist_invoice_series?: string | null;
  external_olist_invoice_model?: string | null;
  external_olist_fulfillment_status?: string | null;
  external_olist_fulfillment_sent_at?: string | null;
  external_olist_fulfillment_note?: string | null;
  external_olist_fulfillment_response?: Record<string, unknown> | null;
  created_by_name: string | null;
  public_token_expires_at?: string | null;
  public_require_otp?: boolean;
  public_viewed_at?: string | null;
  public_accepted_at?: string | null;
  public_rejected_at?: string | null;
  customer_decision_note?: string | null;
  edit_reopened_at?: string | null;
  edit_reopened_by?: string | null;
  edit_reopened_by_name?: string | null;
  edit_reopened_reason?: string | null;
  edit_relocked_at?: string | null;
  pix_payment_snapshot?: PixPaymentSnapshot | null;
};

export type QuoteItemRow = {
  id: string;
  product_image_url?: string | null;
  product_mockup?: import("@/domain/commerce/artwork-options").ProductMockup | null;
  product_variant_id?: string | null;
  sku?: string | null;
  external_olist_product_id?: string | null;
  print_diameter_mm?: string | null;
  print_shape?: string | null;
  print_width_mm?: string | null;
  print_height_mm?: string | null;
  print_corner_style?: string | null;
  print_corner_radius_mm?: string | null;
  print_shape_rotation_degrees?: string | null;
  allow_print_rotation?: boolean | null;
  print_bleed_mm?: string | null;
  print_safe_margin_mm?: string | null;
  width_cm?: string | null;
  length_cm?: string | null;
  description: string;
  quantity: number;
  unit_price: string;
  total_price: string;
  artwork_name?: string | null;
  pricing_rule?: CompositePricingRule | null;
  pricing_group_key?: string | null;
  reference_quantity?: number | null;
  base_unit_price?: string | null;
  manual_unit_price?: boolean | null;
  manual_price_reason?: string | null;
  manual_price_changed_at?: string | null;
  manual_price_changed_by_name?: string | null;
  artworks?: QuoteItemArtworkRow[];
  artwork_ai_attempts?: number;
  artwork_ai_generation_limit?: number;
};

export type QuoteEditLogRow = {
  id: string;
  reason: string | null;
  synced_olist_order_id: string | null;
  before_snapshot: Record<string, unknown>;
  after_snapshot: Record<string, unknown>;
  created_at: string;
  edited_by_name: string | null;
};

export type QuoteItemArtworkRow = {
  id: string;
  quote_item_id: string;
  artwork_name: string | null;
  file_name: string;
  mime_type: string;
  file_size: number;
  data_url: string | null;
  storage_path: string | null;
  original_width_px?: number | null;
  original_height_px?: number | null;
  target_diameter_mm?: string | null;
  target_shape?: string | null;
  target_width_mm?: string | null;
  target_height_mm?: string | null;
  target_corner_style?: string | null;
  target_corner_radius_mm?: string | null;
  target_shape_rotation_degrees?: string | null;
  target_allow_print_rotation?: boolean | null;
  bleed_mm?: string | null;
  safe_margin_mm?: string | null;
  dpi?: number | null;
  prepared_data_url?: string | null;
  prepared_file_name?: string | null;
  prepared_width_px?: number | null;
  prepared_height_px?: number | null;
  quality_status?: "pending" | "warning" | "ready";
  approval_status?: "pending" | "approved" | "rejected";
  preparation_notes?: string | null;
  source_kind?: "upload" | "openrouter" | "retouch" | "pdf_page";
  source_pdf_import_id?: string | null;
  source_pdf_page?: number | null;
  parent_artwork_id?: string | null;
  is_active?: boolean;
  ai_prompt?: string | null;
  approved_at?: string | null;
  prepared_at?: string | null;
  version?: number;
  prepared_storage_path?: string | null;
  production_quantity?: number | null;
  crop_scale?: string | null;
  crop_offset_x?: string | null;
  crop_offset_y?: string | null;
  rotation_degrees?: string | null;
  crop_background_color?: string | null;
};

export type QuoteSnapshotRow = {
  id: string;
  snapshot: Record<string, unknown>;
  created_at: string;
};

export type CreateQuoteInput = {
  productVariantId?: string;
  platformRuleId: string;
  quantity?: number;
  pricingCurve?: PricingCurve;
  pricingRule?: CompositePricingRule;
  items?: Array<{
    productVariantId: string;
    quantity: number;
    artworkName?: string | null;
    pricingCurve?: PricingCurve;
    curveUnitPrice?: number | null;
    manualUnitPrice?: number | null;
    manualPriceReason?: string | null;
    artworkFile?: QuoteArtworkFileInput | null;
  }>;
  artworkName?: string | null;
  artworkFile?: QuoteArtworkFileInput | null;
  customerId?: string | null;
  customerName?: string | null;
  customerDocument?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerPostalCode?: string | null;
  customerAddressLine?: string | null;
  customerAddressNumber?: string | null;
  customerAddressComplement?: string | null;
  customerDistrict?: string | null;
  customerCity?: string | null;
  customerState?: string | null;
  customerExternalOlistId?: string | null;
  shippingTotal?: number;
  includeCommission?: boolean;
  includeFixedFee?: boolean;
  includeSellerShipping?: boolean;
  platformOverride?: Partial<{
    commissionRate: number;
    fixedFee: number;
    sellerShippingCost: number;
    sellerShippingThreshold: number;
  }>;
  validDays?: number;
  paymentTerm?: QuotePaymentTermInput | null;
  includePixPayment?: boolean;
  notes?: string | null;
};

export type UpdateQuoteInput = {
  expectedItemIds?: string[];
  validUntil?: string | null;
  shippingTotal: number;
  discountType: QuoteDiscountType;
  discountValue: number;
  discountReason?: string | null;
  notes?: string | null;
  reason?: string | null;
  items: Array<{
    id?: string | null;
    productVariantId: string;
    description?: string | null;
    quantity: number;
    unitPrice: number;
    artworkName?: string | null;
    priceManuallyEdited?: boolean;
  }>;
};

export type QuoteArtworkFileInput = {
  fileName: string;
  mimeType: string;
  fileSize: number;
  dataUrl: string;
};

export type PublicQuoteTenant = {
  production_settings?: ProductionSettings;
  name: string;
  logo_url: string | null;
  company_document: string | null;
  company_phone: string | null;
  company_site: string | null;
};

export type PublicQuoteDetail = {
  quote: QuoteDetail;
  items: QuoteItemRow[];
  tenant: PublicQuoteTenant;
};

export async function listQuotes(userId: string, tenantId: string): Promise<QuoteRow[]> {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query<QuoteRow>(
      `
        select
          q.id,
          c.name as customer_name,
          q.status,
          q.grand_total,
          q.margin_percent,
          q.created_at
        from quotes q
        left join customers c on c.id = q.customer_id and c.tenant_id = q.tenant_id
        where q.tenant_id = $1
        order by q.created_at desc
        limit 100
      `,
      [tenantId]
    );

    return result.rows;
  });
}

export async function countQuotes(userId: string, tenantId: string): Promise<number> {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query<{ count: string }>(
      "select count(*)::text as count from quotes where tenant_id = $1",
      [tenantId]
    );
    return Number(result.rows[0]?.count ?? 0);
  });
}

export async function getQuoteDetail(userId: string, tenantId: string, quoteId: string) {
  return withTenantContext(userId, tenantId, async (client) => {
    const quoteResult = await client.query<QuoteDetail>(
      `
        select
          q.id,
          q.status,
          q.valid_until,
          q.subtotal,
          q.shipping_total,
          to_jsonb(q)->>'delivery_method' as delivery_method,
          coalesce((to_jsonb(q)->>'shipping_olist_sync_pending')::boolean, false) as shipping_olist_sync_pending,
          q.discount_total,
          q.discount_type,
          q.discount_value,
          q.discount_reason,
          q.grand_total,
          q.margin_amount,
          q.margin_percent,
          q.notes,
          q.created_at,
          c.id as customer_id,
          c.name as customer_name,
          c.document as customer_document,
          c.email as customer_email,
          c.phone as customer_phone,
          c.postal_code as customer_postal_code,
          c.address_line as customer_address_line,
          c.address_number as customer_address_number,
          c.address_complement as customer_address_complement,
          c.district as customer_district,
          c.city as customer_city,
          c.state as customer_state,
          c.external_olist_id as customer_external_olist_id,
          to_jsonb(q)->>'delivery_attention_to' as delivery_attention_to,
          q.external_crm_id,
          to_jsonb(q)->>'external_crm_task_id' as external_crm_task_id,
          to_jsonb(q)->>'external_crm_task_created_at' as external_crm_task_created_at,
          to_jsonb(q)->'external_crm_task_response' as external_crm_task_response,
          to_jsonb(q)->>'external_olist_order_id' as external_olist_order_id,
          to_jsonb(q)->>'external_olist_invoice_id' as external_olist_invoice_id,
          to_jsonb(q)->>'external_olist_invoice_number' as external_olist_invoice_number,
          to_jsonb(q)->>'external_olist_invoice_series' as external_olist_invoice_series,
          to_jsonb(q)->>'external_olist_invoice_model' as external_olist_invoice_model,
          to_jsonb(q)->>'external_olist_fulfillment_status' as external_olist_fulfillment_status,
          to_jsonb(q)->>'external_olist_fulfillment_sent_at' as external_olist_fulfillment_sent_at,
          to_jsonb(q)->>'external_olist_fulfillment_note' as external_olist_fulfillment_note,
          to_jsonb(q)->'external_olist_fulfillment_response' as external_olist_fulfillment_response,
          u.name as created_by_name,
          q.public_token_expires_at,
          q.public_viewed_at,
          q.public_accepted_at,
          q.public_rejected_at,
          q.customer_decision_note
          ,q.pix_payment_snapshot
          ,to_jsonb(q)->>'edit_reopened_at' as edit_reopened_at
          ,to_jsonb(q)->>'edit_reopened_by' as edit_reopened_by
          ,reopen_user.name as edit_reopened_by_name
          ,to_jsonb(q)->>'edit_reopened_reason' as edit_reopened_reason
          ,to_jsonb(q)->>'edit_relocked_at' as edit_relocked_at
        from quotes q
        left join customers c on c.id = q.customer_id and c.tenant_id = q.tenant_id
        left join app_users u on u.id = q.created_by
        left join app_users reopen_user on reopen_user.id::text = to_jsonb(q)->>'edit_reopened_by'
        where q.tenant_id = $1 and q.id = $2
        limit 1
      `,
      [tenantId, quoteId]
    );

    const quote = quoteResult.rows[0] ?? null;
    if (!quote) return null;

    const items = await client.query<QuoteItemRow>(
      `
        select
          qi.id,
          qi.product_variant_id,
          pv.sku,
          cp.snapshot->>'imageUrl' as product_image_url,
          cp.snapshot->'artworkOptions'->'mockup' as product_mockup,
          to_jsonb(pv)->>'external_olist_product_id' as external_olist_product_id,
          to_jsonb(pv)->>'print_diameter_mm' as print_diameter_mm,
          to_jsonb(pv)->>'print_shape' as print_shape, to_jsonb(pv)->>'print_width_mm' as print_width_mm,
          to_jsonb(pv)->>'print_height_mm' as print_height_mm, to_jsonb(pv)->>'print_corner_style' as print_corner_style,
          to_jsonb(pv)->>'print_corner_radius_mm' as print_corner_radius_mm,
          to_jsonb(pv)->>'print_shape_rotation_degrees' as print_shape_rotation_degrees,
          (to_jsonb(pv)->>'allow_print_rotation')::boolean as allow_print_rotation,
          to_jsonb(pv)->>'print_bleed_mm' as print_bleed_mm,
          to_jsonb(pv)->>'print_safe_margin_mm' as print_safe_margin_mm,
          pv.width_cm,
          pv.length_cm,
          qi.description,
          qi.quantity,
          qi.unit_price,
          qi.total_price,
          qi.artwork_name,
          qi.pricing_rule,
          qi.pricing_group_key,
          qi.reference_quantity,
          qi.base_unit_price,
          coalesce((to_jsonb(qi)->>'manual_unit_price')::boolean, false) as manual_unit_price,
          to_jsonb(qi)->>'manual_price_reason' as manual_price_reason,
          to_jsonb(qi)->>'manual_price_changed_at' as manual_price_changed_at,
          manual_user.name as manual_price_changed_by_name,
          coalesce((to_jsonb(qi)->>'artwork_ai_attempts')::integer, 0) as artwork_ai_attempts,
          coalesce((select (to_jsonb(t)->>'artwork_ai_generation_limit')::integer from tenants t where t.id = qi.tenant_id), 3) as artwork_ai_generation_limit
        from quote_items qi
        left join product_variants pv on pv.id = qi.product_variant_id and pv.tenant_id = qi.tenant_id
        left join commerce_products cp on cp.variant_id=qi.product_variant_id and cp.tenant_id=qi.tenant_id
        left join app_users manual_user on manual_user.id::text = to_jsonb(qi)->>'manual_price_changed_by'
        where qi.tenant_id = $1 and qi.quote_id = $2
        order by qi.created_at asc
      `,
      [tenantId, quoteId]
    );

    const artworks = await client.query<QuoteItemArtworkRow>(
      `
        select
          id,
          quote_item_id,
          artwork_name,
          file_name,
          mime_type,
          file_size,
          data_url,
          storage_path,
          original_width_px,
          original_height_px,
          target_diameter_mm,
          target_shape, target_width_mm, target_height_mm, target_corner_style,
          target_corner_radius_mm, target_shape_rotation_degrees, target_allow_print_rotation,
          bleed_mm,
          safe_margin_mm,
          dpi,
          prepared_data_url,
          prepared_file_name,
          prepared_width_px,
          prepared_height_px,
          quality_status,
          approval_status,
          preparation_notes,
          source_kind,
          source_pdf_import_id,
          source_pdf_page,
          parent_artwork_id,
          is_active,
          ai_prompt,
          approved_at,
          prepared_at,
          version,
          prepared_storage_path,
          production_quantity,
          crop_scale,
          crop_offset_x,
          crop_offset_y,
          rotation_degrees,
          crop_background_color
        from quote_item_artworks
        where tenant_id = $1 and quote_id = $2
        order by created_at asc
      `,
      [tenantId, quoteId]
    );
    const artworksByItem = groupArtworksByItem(artworks.rows);

    const snapshots = await client.query<QuoteSnapshotRow>(
      `
        select id, snapshot, created_at
        from quote_calculation_snapshots
        where tenant_id = $1 and quote_id = $2
        order by created_at desc
        limit 5
      `,
      [tenantId, quoteId]
    );

    return {
      quote,
      items: items.rows.map((item) => ({
        ...item,
        artworks: artworksByItem.get(item.id) ?? []
      })),
      snapshots: snapshots.rows
    };
  });
}

export async function createPublicQuoteLink(
  userId: string,
  tenantId: string,
  quoteId: string,
  options?: { requireOtp?: boolean }
): Promise<{ token: string; expiresAt: string; otpCode: string | null; recipient: { email: string; name: string; tenantName: string } | null }> {
  return withTenantContext(userId, tenantId, async (client) => {
    const token = randomBytes(32).toString("base64url");
    const tokenHash = hashPublicToken(token);
    const requireOtp = Boolean(options?.requireOtp);
    const otpCode = requireOtp ? String(randomInt(100000, 1000000)) : null;
    const recipientResult = await client.query<{ email: string | null; name: string | null; tenant_name: string }>(
      `select c.email::text as email, c.name, t.name as tenant_name
       from quotes q
       join tenants t on t.id = q.tenant_id
       left join customers c on c.id = q.customer_id and c.tenant_id = q.tenant_id
       where q.tenant_id = $1 and q.id = $2 limit 1`,
      [tenantId, quoteId]
    );
    const recipientRow = recipientResult.rows[0];
    if (requireOtp && !recipientRow?.email) throw new Error("Cadastre o e-mail do cliente antes de exigir código de acesso.");

    const result = await client.query<{ expires_at: string }>(
      `
        update quotes
        set public_token_hash = $3,
            public_token_encrypted = $8,
            public_token_expires_at = now() + ($4::int || ' days')::interval,
            public_link_revoked_at = null,
            public_require_otp = $5,
            public_otp_hash = $6,
            public_otp_expires_at = case when $5 then now() + ($7::int || ' minutes')::interval else null end,
            public_otp_attempts = 0,
            status = case when status = 'draft' then 'sent' else status end,
            updated_at = now()
        where tenant_id = $1
          and id = $2
          and status not in ('cancelled', 'expired')
        returning public_token_expires_at::text as expires_at
      `,
      [tenantId, quoteId, tokenHash, PUBLIC_QUOTE_LINK_VALID_DAYS, requireOtp, otpCode ? hashPublicQuoteOtp(token, otpCode) : null, PUBLIC_QUOTE_OTP_VALID_MINUTES, encryptTenantSecret({ token })]
    );

    if (!result.rows[0]) throw new Error("Quote not found or unavailable for public sharing.");

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.public_link_create', 'quote', $3, $4)
      `,
      [tenantId, userId, quoteId, JSON.stringify({ validDays: PUBLIC_QUOTE_LINK_VALID_DAYS, requireOtp })]
    );

    return {
      token,
      expiresAt: result.rows[0].expires_at,
      otpCode,
      recipient: recipientRow?.email ? { email: recipientRow.email, name: recipientRow.name ?? "Cliente", tenantName: recipientRow.tenant_name } : null
    };
  });
}

export async function getActivePublicQuoteLink(userId: string, tenantId: string, quoteId: string) {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query<{
      public_token_encrypted: string | null;
      expires_at: string;
      require_otp: boolean;
    }>(
      `select public_token_encrypted, public_token_expires_at::text as expires_at,
              public_require_otp as require_otp
       from quotes
       where tenant_id = $1 and id = $2 and public_token_hash is not null
         and public_token_expires_at > now() and public_link_revoked_at is null
       limit 1`,
      [tenantId, quoteId]
    );
    const row = result.rows[0];
    if (!row) return null;
    if (!row.public_token_encrypted) {
      return { token: null, expiresAt: row.expires_at, requireOtp: row.require_otp };
    }
    try {
      const decrypted = decryptTenantSecret<{ token: string }>(row.public_token_encrypted);
      return { token: decrypted.token, expiresAt: row.expires_at, requireOtp: row.require_otp };
    } catch {
      return { token: null, expiresAt: row.expires_at, requireOtp: row.require_otp };
    }
  });
}

export async function revokePublicQuoteLink(userId: string, tenantId: string, quoteId: string) {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query(
      `update quotes set public_token_hash = null, public_token_encrypted = null, public_token_expires_at = null,
         public_link_revoked_at = now(), public_require_otp = false, public_otp_hash = null,
         public_otp_expires_at = null, public_otp_attempts = 0, updated_at = now()
       where tenant_id = $1 and id = $2 and public_token_hash is not null returning id`,
      [tenantId, quoteId]
    );
    if (!result.rows[0]) return false;
    await client.query(
      `insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
       values ($1, $2, 'quotes.public_link_revoke', 'quote', $3, '{}'::jsonb)`,
      [tenantId, userId, quoteId]
    );
    return true;
  });
}

export async function renewPublicQuoteOtp(token: string) {
  const tokenHash = hashPublicToken(token);
  const code = String(randomInt(100000, 1000000));
  const client = await getPool().connect();
  try {
    const result = await client.query<{ id: string; tenant_id: string; email: string; customer_name: string; tenant_name: string }>(
      `update quotes q set public_otp_hash = $2,
          public_otp_expires_at = now() + ($3::int || ' minutes')::interval,
          public_otp_attempts = 0, updated_at = now()
       from customers c, tenants t
       where q.public_token_hash = $1 and q.public_token_expires_at > now()
         and q.public_link_revoked_at is null and q.public_require_otp = true
         and q.status in ('draft', 'sent') and c.id = q.customer_id
         and c.tenant_id = q.tenant_id and c.email is not null and t.id = q.tenant_id
       returning q.id, q.tenant_id, c.email::text as email, c.name as customer_name, t.name as tenant_name`,
      [tokenHash, hashPublicQuoteOtp(token, code), PUBLIC_QUOTE_OTP_VALID_MINUTES]
    );
    const row = result.rows[0];
    if (!row) return null;
    await client.query(
      `insert into audit_logs (tenant_id, action, entity_type, entity_id, metadata)
       values ($1, 'quotes.public_otp_renew', 'quote', $2, $3)`,
      [row.tenant_id, row.id, JSON.stringify({ publicLink: true })]
    );
    return { code, email: row.email, name: row.customer_name, tenantName: row.tenant_name };
  } finally {
    client.release();
  }
}

export async function getPublicQuoteByToken(token: string): Promise<PublicQuoteDetail | null> {
  const tokenHash = hashPublicToken(token);
  const client = await getPool().connect();
  try {
    const quoteResult = await client.query<QuoteDetail & PublicQuoteTenant>(
      `
        select
          q.id,
          q.status,
          q.valid_until::text as valid_until,
          q.subtotal::text as subtotal,
          q.shipping_total::text as shipping_total,
          to_jsonb(q)->>'delivery_method' as delivery_method,
          coalesce((to_jsonb(q)->>'shipping_olist_sync_pending')::boolean, false) as shipping_olist_sync_pending,
          q.discount_total::text as discount_total,
          q.discount_type,
          q.discount_value::text as discount_value,
          q.discount_reason,
          q.grand_total::text as grand_total,
          q.margin_amount::text as margin_amount,
          q.margin_percent::text as margin_percent,
          q.notes,
          q.created_at::text as created_at,
          c.id as customer_id,
          c.name as customer_name,
          c.document as customer_document,
          c.email::text as customer_email,
          c.phone as customer_phone,
          c.postal_code as customer_postal_code,
          c.address_line as customer_address_line,
          c.address_number as customer_address_number,
          c.address_complement as customer_address_complement,
          c.district as customer_district,
          c.city as customer_city,
          c.state as customer_state,
          c.external_olist_id as customer_external_olist_id,
          to_jsonb(q)->>'delivery_attention_to' as delivery_attention_to,
          q.external_crm_id,
          u.name as created_by_name,
          q.public_token_expires_at::text as public_token_expires_at,
          q.public_require_otp,
          q.public_viewed_at::text as public_viewed_at,
          q.public_accepted_at::text as public_accepted_at,
          q.public_rejected_at::text as public_rejected_at,
          q.customer_decision_note,
          q.pix_payment_snapshot,
          t.name,
          t.logo_url,
          t.company_document,
          t.company_phone,
          t.company_site,
          t.production_settings
        from quotes q
        join tenants t on t.id = q.tenant_id
        left join customers c on c.id = q.customer_id and c.tenant_id = q.tenant_id
        left join app_users u on u.id = q.created_by
        where q.public_token_hash = $1
          and q.public_token_expires_at > now()
          and q.public_link_revoked_at is null
          and q.status not in ('cancelled', 'expired')
        limit 1
      `,
      [tokenHash]
    );

    const quote = quoteResult.rows[0];
    if (!quote) return null;
    const publicQuote: QuoteDetail = {
      ...quote,
      customer_document: null,
      customer_email: maskPublicEmail(quote.customer_email),
      customer_phone: maskPublicPhone(quote.customer_phone),
      customer_postal_code: null,
      customer_address_line: null,
      customer_address_number: null,
      customer_address_complement: null,
      customer_district: null,
      customer_city: null,
      customer_state: null,
      customer_external_olist_id: null,
      external_crm_id: null
    };

    await client.query(
      "update quotes set public_viewed_at = coalesce(public_viewed_at, now()) where id = $1",
      [quote.id]
    );

    const itemsResult = await client.query<QuoteItemRow>(
      `
        select
          qi.id,
          qi.product_variant_id,
          qi.description,
          qi.quantity,
          qi.unit_price::text as unit_price,
          cp.snapshot->>'imageUrl' as product_image_url,
          cp.snapshot->'artworkOptions'->'mockup' as product_mockup,
          qi.total_price::text as total_price,
          qi.artwork_name,
          qi.pricing_rule,
          qi.pricing_group_key,
          qi.reference_quantity,
          qi.base_unit_price::text as base_unit_price,
          to_jsonb(pv)->>'print_diameter_mm' as print_diameter_mm,
          to_jsonb(pv)->>'print_shape' as print_shape, to_jsonb(pv)->>'print_width_mm' as print_width_mm,
          to_jsonb(pv)->>'print_height_mm' as print_height_mm, to_jsonb(pv)->>'print_corner_style' as print_corner_style,
          to_jsonb(pv)->>'print_corner_radius_mm' as print_corner_radius_mm,
          to_jsonb(pv)->>'print_shape_rotation_degrees' as print_shape_rotation_degrees,
          (to_jsonb(pv)->>'allow_print_rotation')::boolean as allow_print_rotation,
          to_jsonb(pv)->>'print_bleed_mm' as print_bleed_mm,
          to_jsonb(pv)->>'print_safe_margin_mm' as print_safe_margin_mm,
          pv.width_cm,
          pv.length_cm,
          coalesce((to_jsonb(qi)->>'artwork_ai_attempts')::integer, 0) as artwork_ai_attempts,
          coalesce((select (to_jsonb(t)->>'artwork_ai_generation_limit')::integer from tenants t where t.id = qi.tenant_id), 3) as artwork_ai_generation_limit
        from quote_items qi
        left join product_variants pv on pv.id = qi.product_variant_id and pv.tenant_id = qi.tenant_id
        left join commerce_products cp on cp.variant_id=qi.product_variant_id and cp.tenant_id=qi.tenant_id
        where qi.quote_id = $1
        order by qi.created_at asc
      `,
      [quote.id]
    );
    const artworks = await client.query<QuoteItemArtworkRow>(
      `
        select
          id,
          quote_item_id,
          artwork_name,
          file_name,
          mime_type,
          file_size,
          data_url,
          storage_path,
          prepared_data_url,
          prepared_storage_path,
          target_diameter_mm,
          target_shape, target_width_mm, target_height_mm, target_corner_style,
          target_corner_radius_mm, target_shape_rotation_degrees, target_allow_print_rotation,
          dpi,
          quality_status,
          approval_status,
          preparation_notes,
          source_kind,
          source_pdf_import_id,
          source_pdf_page,
          parent_artwork_id,
          is_active,
          crop_scale,
          crop_offset_x,
          crop_offset_y,
          rotation_degrees,
          crop_background_color,
          version,
          production_quantity
        from quote_item_artworks
        where quote_id = $1
        order by created_at asc
      `,
      [quote.id]
    );
    const artworksByItem = groupArtworksByItem(artworks.rows);

    return {
      quote: publicQuote,
      items: itemsResult.rows.map((item) => ({
        ...item,
        artworks: artworksByItem.get(item.id) ?? []
      })),
      tenant: {
        name: quote.name,
        logo_url: quote.logo_url,
        company_document: quote.company_document,
        company_phone: quote.company_phone,
        company_site: quote.company_site,
        production_settings: quote.production_settings
      }
    };
  } finally {
    client.release();
  }
}

export async function decidePublicQuote(
  token: string,
  decision: "accepted" | "rejected",
  note?: string | null,
  options?: { acceptArtworkAsIs?: boolean; otpCode?: string | null }
): Promise<{ id: string; status: QuoteStatus } | null> {
  const tokenHash = hashPublicToken(token);
  const client = await getPool().connect();
  let acceptedArtworkAsIs = false;
  try {
    await client.query("begin");
    const access = await client.query<{
      id: string; public_require_otp: boolean; public_otp_hash: string | null;
      public_otp_expires_at: string | null; public_otp_attempts: number;
    }>(
      `select id, public_require_otp, public_otp_hash, public_otp_expires_at::text, public_otp_attempts
       from quotes where public_token_hash = $1 and public_token_expires_at > now()
         and public_link_revoked_at is null and status in ('draft', 'sent') for update`,
      [tokenHash]
    );
    const accessRow = access.rows[0];
    if (!accessRow) {
      await client.query("rollback");
      return null;
    }
    if (accessRow.public_require_otp) {
      const valid = Boolean(
        options?.otpCode && accessRow.public_otp_hash && accessRow.public_otp_expires_at
        && new Date(accessRow.public_otp_expires_at).getTime() > Date.now()
        && accessRow.public_otp_attempts < 5
        && verifyPublicQuoteOtp(token, options.otpCode, accessRow.public_otp_hash)
      );
      if (!valid) {
        await client.query("update quotes set public_otp_attempts = public_otp_attempts + 1 where id = $1", [accessRow.id]);
        await client.query("commit");
        throw new Error("Código de acesso inválido ou expirado. Solicite um novo código e tente novamente.");
      }
    }
    if (decision === "accepted") {
      const pendingArtwork = await client.query<{ description: string }>(
        `select qi.description
         from quotes q
         join quote_items qi on qi.quote_id = q.id and qi.tenant_id = q.tenant_id
         where q.public_token_hash = $1 and q.public_token_expires_at > now()
           and q.status in ('draft', 'sent')
           and (qi.artwork_name is not null or exists (
             select 1 from quote_item_artworks existing
             where existing.quote_id = q.id and existing.quote_item_id = qi.id and existing.is_active = true
           ))
           and not exists (
             select 1 from quote_item_artworks approved
             where approved.quote_id = q.id and approved.quote_item_id = qi.id
               and approved.approval_status = 'approved' and approved.is_active = true
           )
         limit 1`,
        [tokenHash]
      );
      if (pendingArtwork.rows[0] && !options?.acceptArtworkAsIs) {
        throw new Error(`Selecione, reenquadre e aprove uma arte para ${pendingArtwork.rows[0].description} antes de aceitar o orçamento.`);
      }
      acceptedArtworkAsIs = Boolean(pendingArtwork.rows[0] && options?.acceptArtworkAsIs);
    }
    const result = await client.query<{ id: string; tenant_id: string; status: QuoteStatus }>(
      `
        update quotes
        set status = $2,
            public_accepted_at = case when $2 = 'accepted' then now() else public_accepted_at end,
            public_rejected_at = case when $2 = 'rejected' then now() else public_rejected_at end,
            customer_decision_note = $3,
            updated_at = now()
        where public_token_hash = $1
          and public_token_expires_at > now()
          and public_link_revoked_at is null
          and status in ('draft', 'sent')
        returning id, tenant_id, status
      `,
      [tokenHash, decision, clean(note)]
    );

    const row = result.rows[0];
    if (!row) {
      await client.query("rollback");
      return null;
    }

    await client.query(
      `
        insert into audit_logs (tenant_id, action, entity_type, entity_id, metadata)
        values ($1, 'quotes.public_decision', 'quote', $2, $3)
      `,
      [row.tenant_id, row.id, JSON.stringify({
        decision,
        hasNote: Boolean(clean(note)),
        acceptedArtworkAsIs
      })]
    );

    await client.query("commit");
    return { id: row.id, status: row.status };
  } catch (error) {
    if (!(error instanceof Error && error.message.startsWith("Código de acesso inválido"))) {
      await client.query("rollback").catch(() => null);
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function updateQuoteExternalCrmId(
  userId: string,
  tenantId: string,
  quoteId: string,
  externalCrmId: string
) {
  return withTenantContext(userId, tenantId, async (client) => {
    await client.query(
      `
        update quotes
        set external_crm_id = $3,
            updated_at = now()
        where tenant_id = $1 and id = $2
      `,
      [tenantId, quoteId, externalCrmId]
    );

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.crm_sync', 'quote', $3, $4)
      `,
      [tenantId, userId, quoteId, JSON.stringify({ externalCrmId })]
    );
  });
}

export async function updateQuoteExternalOlistIds(
  userId: string,
  tenantId: string,
  quoteId: string,
  input: {
    orderId?: string | null;
    invoiceId?: string | null;
    invoiceNumber?: string | null;
    invoiceSeries?: string | null;
    invoiceModel?: string | null;
  }
) {
  return withTenantContext(userId, tenantId, async (client) => {
    await client.query(
      `
        update quotes
        set external_olist_order_id = coalesce($3, external_olist_order_id),
            external_olist_invoice_id = coalesce($4, external_olist_invoice_id),
            external_olist_invoice_number = coalesce($5, external_olist_invoice_number),
            external_olist_invoice_series = coalesce($6, external_olist_invoice_series),
            external_olist_invoice_model = coalesce($7, external_olist_invoice_model),
            updated_at = now()
        where tenant_id = $1 and id = $2
      `,
      [
        tenantId,
        quoteId,
        input.orderId ?? null,
        input.invoiceId ?? null,
        input.invoiceNumber ?? null,
        input.invoiceSeries ?? null,
        input.invoiceModel ?? null
      ]
    );

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.olist_external_ids', 'quote', $3, $4)
      `,
      [tenantId, userId, quoteId, JSON.stringify(input)]
    );
  });
}

export async function markQuoteOlistCrmTask(
  userId: string,
  tenantId: string,
  quoteId: string,
  input: {
    taskId?: string | null;
    response?: unknown;
  }
) {
  return withTenantContext(userId, tenantId, async (client) => {
    await client.query(
      `
        update quotes
        set external_crm_task_id = coalesce($3, external_crm_task_id),
            external_crm_task_created_at = coalesce(external_crm_task_created_at, now()),
            external_crm_task_response = coalesce($4::jsonb, external_crm_task_response),
            updated_at = now()
        where tenant_id = $1 and id = $2
      `,
      [tenantId, quoteId, input.taskId ?? null, input.response === undefined ? null : JSON.stringify(input.response)]
    );

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.crm_task_sync', 'quote', $3, $4)
      `,
      [tenantId, userId, quoteId, JSON.stringify({ taskId: input.taskId ?? null })]
    );
  });
}

export async function markQuoteOlistFulfillment(
  userId: string,
  tenantId: string,
  quoteId: string,
  input: {
    note?: string | null;
    responsibleExternalId?: string | null;
    orderId?: string | null;
    shipment?: unknown;
  }
) {
  return withTenantContext(userId, tenantId, async (client) => {
    const response = {
      mode: "pricing_pro_controlled",
      provider: "olist",
      orderId: input.orderId ?? null,
      responsibleExternalId: input.responsibleExternalId ?? null,
      shipment: input.shipment ?? null,
      markedAt: new Date().toISOString()
    };

    const result = await client.query<{
      external_olist_fulfillment_status: string;
      external_olist_fulfillment_sent_at: string;
    }>(
      `
        update quotes
        set external_olist_fulfillment_status = 'sent_to_fulfillment',
            external_olist_fulfillment_sent_at = now(),
            external_olist_fulfillment_note = $3,
            external_olist_fulfillment_response = $4::jsonb,
            updated_at = now()
        where tenant_id = $1 and id = $2
        returning external_olist_fulfillment_status, external_olist_fulfillment_sent_at
      `,
      [tenantId, quoteId, input.note ?? null, JSON.stringify(response)]
    );

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.olist_fulfillment', 'quote', $3, $4)
      `,
      [tenantId, userId, quoteId, JSON.stringify({ ...input, response })]
    );

    return result.rows[0] ?? null;
  });
}

export async function updateQuoteStatus(
  userId: string,
  tenantId: string,
  quoteId: string,
  nextStatus: QuoteStatus
) {
  return withTenantContext(userId, tenantId, async (client) => {
    const currentResult = await client.query<{ status: QuoteStatus }>(
      "select status from quotes where tenant_id = $1 and id = $2 limit 1",
      [tenantId, quoteId]
    );
    const current = currentResult.rows[0];
    if (!current) throw new Error("Quote not found.");
    if (!canTransitionQuoteStatus(current.status, nextStatus)) {
      throw new Error(`Invalid status transition from ${current.status} to ${nextStatus}.`);
    }

    await client.query(
      `
        update quotes
        set status = $3,
            updated_at = now()
        where tenant_id = $1 and id = $2
      `,
      [tenantId, quoteId, nextStatus]
    );

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.status_update', 'quote', $3, $4)
      `,
      [tenantId, userId, quoteId, JSON.stringify({ from: current.status, to: nextStatus })]
    );

    return { id: quoteId, status: nextStatus };
  });
}

export async function deleteQuote(userId: string, tenantId: string, quoteId: string) {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query<{ id: string; customer_id: string | null; grand_total: string }>(
      `
        delete from quotes
        where tenant_id = $1 and id = $2
        returning id, customer_id, grand_total
      `,
      [tenantId, quoteId]
    );

    const deleted = result.rows[0] ?? null;
    if (!deleted) return null;

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.delete', 'quote', $3, $4)
      `,
      [
        tenantId,
        userId,
        quoteId,
        JSON.stringify({
          customerId: deleted.customer_id,
          grandTotal: deleted.grand_total
        })
      ]
    );

    return deleted;
  });
}

export async function createQuote(userId: string, tenantId: string, input: CreateQuoteInput) {
  return withTenantContext(userId, tenantId, async (client) => {
    if (input.items?.length) {
      return createCompositeQuoteWithClient(client, userId, tenantId, input);
    }

    if (!input.productVariantId || !input.quantity) {
      throw new Error("Product variant and quantity are required.");
    }

    const variantResult = await client.query<{
      variant_id: string;
      variant_name: string;
      product_name: string;
      unit_cost: string;
      unit_weight_kg: string;
      curve_mode: PricingCurveMode | null;
      anchors: Record<string, string> | null;
    }>(
      `
        select
          v.id as variant_id,
          v.name as variant_name,
          p.name as product_name,
          v.unit_cost,
          v.unit_weight_kg,
          pc.mode as curve_mode,
          (
            select jsonb_object_agg(pa.quantity::text, pa.unit_price order by pa.quantity)
            from pricing_anchors pa
            where pa.pricing_curve_id = pc.id
              and pa.tenant_id = pc.tenant_id
          ) as anchors
        from product_variants v
        join products p on p.id = v.product_id and p.tenant_id = v.tenant_id
        left join lateral (
          select pc.*
          from pricing_curves pc
          where pc.product_variant_id = v.id
            and pc.tenant_id = v.tenant_id
            and pc.active = true
            and (pc.platform_rule_id = $3 or pc.platform_rule_id is null)
          order by case when pc.platform_rule_id = $3 then 0 else 1 end, pc.version desc, pc.created_at desc
          limit 1
        ) pc on true
        where v.tenant_id = $1 and v.id = $2 and v.active = true and p.active = true
        limit 1
      `,
      [tenantId, input.productVariantId, input.platformRuleId]
    );

    const variant = variantResult.rows[0];
    if (!variant) throw new Error("Product variant not found.");
    if (!variant.anchors) throw new Error("Active pricing curve not found.");

    const platformResult = await client.query<{
      id: string;
      key: string;
      name: string;
      commission_rate: string;
      fixed_fee: string;
      seller_shipping_cost: string;
      seller_shipping_threshold: string;
    }>(
      `
        select id, key, name, commission_rate, fixed_fee, seller_shipping_cost, seller_shipping_threshold
        from platform_rules
        where tenant_id = $1 and id = $2 and active = true
        limit 1
      `,
      [tenantId, input.platformRuleId]
    );

    const platform = platformResult.rows[0];
    if (!platform) throw new Error("Platform rule not found.");

    const customerId = await resolveQuoteCustomer(client, tenantId, input);

    const effectivePlatform = buildEffectivePlatform(input, platform);

    const calculation = calculateQuote({
      quantity: input.quantity,
      unitCost: Number(variant.unit_cost),
      method: "anchors",
      curve: resolveQuotePricingCurve(input.pricingCurve, variant.curve_mode, variant.anchors),
      platform: effectivePlatform
    });

    const validDays = Math.max(1, Math.min(90, input.validDays ?? 7));
    const shippingTotal = Math.max(0, input.shippingTotal ?? 0);
    const grandTotal = calculation.subtotal + shippingTotal;
    const pixPaymentSnapshot = await resolveTenantPixPaymentSnapshot(client, tenantId, input.includePixPayment);
    const quoteResult = await client.query<{ id: string }>(
      `
        insert into quotes (
          tenant_id,
          customer_id,
          created_by,
          status,
          valid_until,
          subtotal,
          shipping_total,
          discount_total,
          grand_total,
          margin_amount,
          margin_percent,
          notes,
          pix_payment_snapshot
        )
        values (
          $1,
          $2,
          $3,
          'draft',
          current_date + $4::int,
          $5,
          $6,
          0,
          $7,
          $8,
          $9,
          $10,
          $11
        )
        returning id
      `,
      [
        tenantId,
        customerId,
        userId,
        validDays,
        calculation.subtotal,
        shippingTotal,
        grandTotal,
        calculation.profit,
        calculation.marginPercent,
        input.notes || null,
        pixPaymentSnapshot ? JSON.stringify(pixPaymentSnapshot) : null
      ]
    );

    const quoteId = quoteResult.rows[0].id;
    await insertQuotePaymentTerm(client, tenantId, userId, quoteId, input.paymentTerm);

    const quoteItemResult = await client.query<{ id: string }>(
      `
        insert into quote_items (
          tenant_id,
          quote_id,
          product_variant_id,
          description,
          quantity,
          unit_price,
          total_price
        )
        values ($1, $2, $3, $4, $5, $6, $7)
        returning id
      `,
      [
        tenantId,
        quoteId,
        variant.variant_id,
        `${variant.product_name} - ${variant.variant_name}`,
        calculation.quantity,
        calculation.finalUnitPrice,
        calculation.subtotal
      ]
    );
    await insertQuoteItemArtwork(client, tenantId, userId, quoteId, quoteItemResult.rows[0].id, {
      artworkName: input.artworkName ?? null,
      artworkFile: input.artworkFile ?? null
    });

    await client.query(
      `
        insert into quote_calculation_snapshots (tenant_id, quote_id, snapshot)
        values ($1, $2, $3)
      `,
      [
        tenantId,
        quoteId,
        JSON.stringify({
          ...createQuoteCalculationSnapshot({
            request: input,
            product: variant,
            platform,
            calculation
          }),
          effectivePlatform
        })
      ]
    );

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id)
        values ($1, $2, 'quotes.create', 'quote', $3)
      `,
      [tenantId, userId, quoteId]
    );

    return { id: quoteId, calculation };
  });
}

export async function updateQuoteShippingTotal(
  userId: string,
  tenantId: string,
  quoteId: string,
  shippingTotal: number,
  options: { expectedShippingTotal?: number; reason?: string } = {}
) {
  return withTenantContext(userId, tenantId, async (client) => {
    const amount = roundMoney(clampNumber(shippingTotal, 0, 100000, 0));
    const previous = await client.query<QuoteDetail>("select * from quotes where tenant_id = $1 and id = $2 for update", [tenantId, quoteId]);
    if (!previous.rows[0]) return null;
    const blocked = quoteShippingEditBlock(previous.rows[0]);
    if (blocked) throw new QuoteShippingError(blocked);
    if (options.expectedShippingTotal !== undefined && Math.abs(Number(previous.rows[0].shipping_total) - options.expectedShippingTotal) >= .005) {
      throw new QuoteShippingError("O frete mudou desde que você abriu o orçamento. Atualize a página antes de salvar.");
    }
    const result = await client.query<{ id: string; shipping_total: string; grand_total: string }>(
      `
        update quotes
        set shipping_total = $3::numeric,
            grand_total = subtotal + $3::numeric - discount_total,
            delivery_method = case when $3::numeric > 0 then 'delivery' else delivery_method end,
            notes = $4::text,
            shipping_olist_sync_pending = case when shipping_total <> $3::numeric and external_olist_order_id is not null then true else shipping_olist_sync_pending end,
            updated_at = now()
        where tenant_id = $1 and id = $2
        returning id, shipping_total::text, grand_total::text
      `,
      [tenantId, quoteId, amount, quoteShippingAmountNotes(previous.rows[0].notes, amount)]
    );

    const quote = result.rows[0];
    if (!quote) return null;

    await rebalanceQuotePaymentInstallments(client, tenantId, quoteId, Number(quote.grand_total));
    if (Math.abs(Number(previous.rows[0].shipping_total) - amount) >= .005) {
      await client.query(`insert into quote_edit_logs (tenant_id, quote_id, edited_by, reason, before_snapshot, after_snapshot)
        values ($1, $2, $3, $4, $5, $6)`, [tenantId, quoteId, userId, options.reason ?? "Frete atualizado no orçamento.",
        JSON.stringify({ quote: { shippingTotal: Number(previous.rows[0].shipping_total), grandTotal: Number(previous.rows[0].grand_total) } }),
        JSON.stringify({ quote: { shippingTotal: amount, grandTotal: Number(quote.grand_total) } })]);
    }

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.shipping_update', 'quote', $3, $4)
      `,
      [tenantId, userId, quoteId, JSON.stringify({ shippingTotal: amount })]
    );

    return quote;
  });
}

export async function updateQuotePixPayment(
  userId: string,
  tenantId: string,
  quoteId: string,
  include: boolean
): Promise<PixPaymentSnapshot | null> {
  return withTenantContext(userId, tenantId, async (client) => {
    const snapshot = await resolveTenantPixPaymentSnapshot(client, tenantId, include);
    const result = await client.query<{ pix_payment_snapshot: PixPaymentSnapshot | null }>(
      `
        update quotes
        set pix_payment_snapshot = $3::jsonb,
            updated_at = now()
        where tenant_id = $1 and id = $2
        returning pix_payment_snapshot
      `,
      [tenantId, quoteId, snapshot ? JSON.stringify(snapshot) : null]
    );
    if (!result.rows[0]) throw new Error("Orçamento não encontrado.");

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.pix_payment_update', 'quote', $3, $4)
      `,
      [tenantId, userId, quoteId, JSON.stringify({ included: Boolean(snapshot), keyType: snapshot?.keyType ?? null })]
    );

    return result.rows[0].pix_payment_snapshot;
  });
}

export async function listQuoteEditLogs(
  userId: string,
  tenantId: string,
  quoteId: string
): Promise<QuoteEditLogRow[]> {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query<QuoteEditLogRow>(
      `
        select
          qel.id,
          qel.reason,
          qel.synced_olist_order_id,
          qel.before_snapshot,
          qel.after_snapshot,
          qel.created_at,
          u.name as edited_by_name
        from quote_edit_logs qel
        left join app_users u on u.id = qel.edited_by
        where qel.tenant_id = $1 and qel.quote_id = $2
        order by qel.created_at desc
        limit 20
      `,
      [tenantId, quoteId]
    );

    return result.rows;
  });
}

export async function updateQuoteEditable(
  userId: string,
  tenantId: string,
  quoteId: string,
  input: UpdateQuoteInput & { syncedOlistOrderId?: string | null }
) {
  return withTenantContext(userId, tenantId, async (client) => {
      const quoteResult = await client.query<QuoteDetail>(
        `
          select
            q.id,
            q.status,
            q.valid_until::text as valid_until,
            q.subtotal::text as subtotal,
            q.shipping_total::text as shipping_total,
            q.discount_total::text as discount_total,
            q.discount_type,
            q.discount_value::text as discount_value,
            q.discount_reason,
            q.grand_total::text as grand_total,
            q.margin_amount::text as margin_amount,
            q.margin_percent::text as margin_percent,
            q.notes,
            q.created_at,
            q.customer_id,
            null::text as customer_name,
            null::text as customer_document,
            null::text as customer_email,
            null::text as customer_phone,
            null::text as customer_postal_code,
            null::text as customer_address_line,
            null::text as customer_address_number,
            null::text as customer_address_complement,
            null::text as customer_district,
            null::text as customer_city,
            null::text as customer_state,
            null::text as customer_external_olist_id,
            to_jsonb(q)->>'delivery_attention_to' as delivery_attention_to,
            q.external_crm_id,
            to_jsonb(q)->>'external_olist_order_id' as external_olist_order_id,
            to_jsonb(q)->>'external_olist_invoice_id' as external_olist_invoice_id,
            to_jsonb(q)->>'public_accepted_at' as public_accepted_at,
            to_jsonb(q)->>'edit_reopened_at' as edit_reopened_at,
            to_jsonb(q)->>'edit_relocked_at' as edit_relocked_at,
            null::text as created_by_name
          from quotes q
          where q.tenant_id = $1 and q.id = $2
          for update
        `,
        [tenantId, quoteId]
      );
      const quote = quoteResult.rows[0];
      if (!quote) throw new Error("Quote not found.");
      if (quote.external_olist_invoice_id) throw new Error("Orçamento com nota fiscal Olist não pode ser editado.");
      if ((quote.public_accepted_at || quote.status === "accepted") && !isQuoteAdministrativeEditingOpen({ editReopenedAt: quote.edit_reopened_at, editRelockedAt: quote.edit_relocked_at })) {
        throw new Error("Orçamento aceito pelo cliente está fechado para edição.");
      }

      const currentItemsResult = await client.query<QuoteItemRow>(
        `
          select
            id,
            product_variant_id,
            description,
            quantity,
            unit_price,
            total_price,
            artwork_name,
            coalesce((to_jsonb(quote_items)->>'manual_unit_price')::boolean, false) as manual_unit_price,
            to_jsonb(quote_items)->>'manual_price_reason' as manual_price_reason
          from quote_items
          where tenant_id = $1 and quote_id = $2
          order by created_at asc
          for update
        `,
        [tenantId, quoteId]
      );
      const currentItems = currentItemsResult.rows;
      const itemChanges = validateQuoteItemEdit(currentItems, input.items, input.expectedItemIds);
      const currentItemMap = new Map(currentItems.map((item) => [item.id, item]));

      const variants = await findQuoteEditVariants(client, tenantId, input.items.map((item) => item.productVariantId));
      const variantMap = new Map(variants.map((variant) => [variant.variant_id, variant]));
      const beforeSnapshot = { quote, items: currentItems };
      const reason = clean(input.reason);
      const changedUnitPrice = input.items.some((item) => {
        const current = item.id ? currentItemMap.get(item.id) : null;
        return !current || Math.abs(roundMoney(Number(current.unit_price)) - roundMoney(item.unitPrice)) >= 0.0001;
      });
      if (changedUnitPrice && !reason) throw new Error("Informe o motivo da alteração manual de preço.");

      let subtotal = 0;
      let totalCost = 0;
      const updatedItems = [];
      for (const item of input.items) {
        const current = currentItemMap.get(item.id as string);
        const variant = variantMap.get(item.productVariantId);
        if (!variant) throw new Error("Produto selecionado não encontrado.");

        const quantity = Math.max(1, Math.trunc(item.quantity));
        const unitPrice = roundMoney(clampNumber(item.unitPrice, 0, 100000, Number(current?.unit_price ?? 0)));
        const totalPrice = roundMoney(quantity * unitPrice);
        const itemChangedPrice = !current || Math.abs(Number(current.unit_price) - unitPrice) >= 0.0001;
        const manualUnitPrice = current ? Boolean(current.manual_unit_price) || itemChangedPrice : Boolean(item.priceManuallyEdited);
        const manualReason = itemChangedPrice ? reason : current?.manual_price_reason ?? null;
        const description = clean(item.description)
          ?? (current?.product_variant_id === variant.variant_id ? current.description : `${variant.product_name} - ${variant.variant_name}`);
        let savedItemId = current?.id;
        if (!current) {
          const inserted = await client.query<{ id: string }>(
            `insert into quote_items (
              tenant_id, quote_id, product_variant_id, description, quantity, unit_price,
              total_price, artwork_name, pricing_rule, reference_quantity,
              manual_unit_price, manual_price_reason, manual_price_changed_by, manual_price_changed_at
            ) values ($1, $2, $3, $4, $5, $6, $7, $8, 'per_item', $5, $9, $10, $11::uuid, now())
            returning id`,
            [tenantId, quoteId, variant.variant_id, description, quantity, unitPrice, totalPrice,
              clean(item.artworkName), manualUnitPrice, manualReason, userId]
          );
          savedItemId = inserted.rows[0].id;
        } else {
        await client.query(
          `
            update quote_items
            set product_variant_id = $4,
                description = $5,
                quantity = $6,
                unit_price = $7,
                total_price = $8,
                artwork_name = $9,
                manual_unit_price = $10,
                manual_price_reason = $11,
                manual_price_changed_by = case when $12::boolean then $13::uuid else manual_price_changed_by end,
                manual_price_changed_at = case when $12::boolean then now() else manual_price_changed_at end
            where tenant_id = $1 and quote_id = $2 and id = $3
          `,
          [
            tenantId,
            quoteId,
            current.id,
            variant.variant_id,
            description,
            quantity,
            unitPrice,
            totalPrice,
            clean(item.artworkName),
            manualUnitPrice,
            manualReason,
            itemChangedPrice,
            userId
          ]
        );
        }

        await client.query(
          `
            update quote_item_artworks
            set artwork_name = $4
            where tenant_id = $1 and quote_id = $2 and quote_item_id = $3
          `,
          [tenantId, quoteId, savedItemId, clean(item.artworkName)]
        );

        subtotal = roundMoney(subtotal + totalPrice);
        totalCost += quantity * Number(variant.unit_cost);
        updatedItems.push({
          id: savedItemId,
          productVariantId: variant.variant_id,
          description,
          quantity,
          unitPrice,
          totalPrice,
          artworkName: clean(item.artworkName),
          manualUnitPrice,
          manualPriceReason: manualReason
        });
      }

      if (itemChanges.removedIds.length) {
        await client.query(
          "delete from quote_items where tenant_id = $1 and quote_id = $2 and id = any($3::uuid[])",
          [tenantId, quoteId, itemChanges.removedIds]
        );
      }

      const shippingTotal = clampNumber(input.shippingTotal, 0, 100000, Number(quote.shipping_total));
      const discount = calculateQuoteDiscount(subtotal, input.discountType, input.discountValue);
      const discountTotal = discount.total;
      const discountChanged = Math.abs(discountTotal - Number(quote.discount_total)) >= 0.01
        || discount.type !== (quote.discount_type ?? (Number(quote.discount_total) > 0 ? "fixed" : "none"));
      const discountReason = discountTotal > 0 ? clean(input.discountReason) : null;
      if (discountTotal > 0 && !discountReason) throw new Error("Informe o motivo do desconto.");
      const itemChangeSummary = itemChanges.addedCount || itemChanges.removedIds.length
        ? `Produtos adicionados: ${itemChanges.addedCount}; removidos: ${itemChanges.removedIds.length}.`
        : null;
      const editLogReason = [itemChangeSummary, reason ?? (discountChanged ? discountReason : null)].filter(Boolean).join(" ") || null;
      const grandTotal = roundMoney(subtotal + shippingTotal - discountTotal);
      const netProductRevenue = subtotal - discountTotal;
      const marginAmount = netProductRevenue - totalCost;
      const marginPercent = netProductRevenue > 0 ? (marginAmount / netProductRevenue) * 100 : 0;
      const validUntil = clean(input.validUntil);

      const updatedQuoteResult = await client.query<{ id: string }>(
        `
          update quotes
          set valid_until = coalesce($3::date, valid_until),
              subtotal = $4,
              shipping_total = $5::numeric,
              delivery_method = case when $5::numeric > 0 then 'delivery' else delivery_method end,
              shipping_olist_sync_pending = case when shipping_total <> $5::numeric and external_olist_order_id is not null then true else shipping_olist_sync_pending end,
              discount_type = $6,
              discount_value = $7,
              discount_total = $8,
              discount_reason = $9,
              grand_total = $10,
              margin_amount = $11,
              margin_percent = $12,
              notes = $13,
              updated_at = now()
          where tenant_id = $1 and id = $2
          returning id
        `,
        [
          tenantId,
          quoteId,
          validUntil,
          subtotal,
          shippingTotal,
          discount.type,
          discount.value,
          discountTotal,
          discountReason,
          grandTotal,
          marginAmount,
          marginPercent,
          input.notes ?? null
        ]
      );
      if (!updatedQuoteResult.rows[0]) throw new Error("Quote not found.");

      const afterSnapshot = {
        quote: {
          id: quoteId,
          validUntil,
          subtotal,
          shippingTotal,
          discountTotal,
          discountType: discount.type,
          discountValue: discount.value,
          discountReason,
          grandTotal,
          marginAmount,
          marginPercent,
          notes: input.notes ?? null
        },
        items: updatedItems
      };

      await rebalanceQuotePaymentInstallments(client, tenantId, quoteId, grandTotal);

      await client.query(
        `
          insert into quote_edit_logs (
            tenant_id,
            quote_id,
            edited_by,
            reason,
            synced_olist_order_id,
            before_snapshot,
            after_snapshot
          )
          values ($1, $2, $3, $4, $5, $6, $7)
        `,
        [
          tenantId,
          quoteId,
          userId,
          editLogReason,
          input.syncedOlistOrderId ?? null,
          JSON.stringify(beforeSnapshot),
          JSON.stringify(afterSnapshot)
        ]
      );

      await client.query(
        `
          insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
          values ($1, $2, 'quotes.edit', 'quote', $3, $4)
        `,
        [tenantId, userId, quoteId, JSON.stringify({ reason: editLogReason, changedUnitPrice, discountChanged, discountTotal, syncedOlistOrderId: input.syncedOlistOrderId ?? null })]
      );

      return { id: quoteId, subtotal, shippingTotal, discountTotal, grandTotal };
  });
}

export async function addQuoteItemArtwork(
  userId: string,
  tenantId: string,
  quoteId: string,
  quoteItemId: string,
  input: {
    artworkName?: string | null;
    artworkFile: QuoteArtworkFileInput;
    storagePath?: string | null;
    sourceKind?: "upload" | "retouch";
    parentArtworkId?: string | null;
    productionQuantity?: number | null;
    studioTransfer?: { operationId: string; variantId: string };
  }
): Promise<QuoteItemArtworkRow> {
  return withTenantContext(userId, tenantId, async (client) => {
    await assertQuoteArtworkEditable(client, tenantId, quoteId, quoteItemId);
    if (input.studioTransfer) {
      const transfer = input.studioTransfer;
      await client.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [`studio-transfer:${tenantId}:${transfer.operationId}`]);
      const existing = await client.query<QuoteItemArtworkRow>("select * from quote_item_artworks where tenant_id=$1 and quote_id=$2 and quote_item_id=$3 and id=$4", [tenantId, quoteId, quoteItemId, transfer.operationId]);
      if (existing.rows[0]) return existing.rows[0];
      const item = await client.query("select id from quote_items where tenant_id=$1 and quote_id=$2 and id=$3 and product_variant_id=$4", [tenantId, quoteId, quoteItemId, transfer.variantId]);
      if (!item.rowCount) throw new Error("O produto do orçamento mudou. Reabra o estúdio a partir do item correto.");
    }
    const artworkFile = normalizeArtworkFile(input.artworkFile);
    if (!artworkFile || !artworkFile.mimeType.startsWith("image/")) {
      throw new Error("Arquivo de imagem inválido. Use PNG, JPEG ou WebP com até 3 MB.");
    }
    if (artworkFile.fileSize > 3 * 1024 * 1024) {
      throw new Error("A imagem deve ter no máximo 3 MB.");
    }

    const currentResult = await client.query<Pick<QuoteItemArtworkRow, "id" | "file_name" | "mime_type" | "file_size" | "source_kind">>(
      `
        select id, file_name, mime_type, file_size, source_kind
        from quote_item_artworks
        where tenant_id = $1 and quote_id = $2 and quote_item_id = $3
        order by created_at asc
      `,
      [tenantId, quoteId, quoteItemId]
    );
    const independentImages = currentResult.rows.filter((artwork) => countsTowardIndependentArtworkLimit(artwork.source_kind));
    if (input.sourceKind !== "retouch" && independentImages.length >= 10) {
      throw new Error("Cada item pode ter no máximo 10 imagens de arte.");
    }
    if (currentResult.rows.length >= 100) throw new Error("Cada item pode ter no máximo 100 artes no total.");
    if (input.parentArtworkId) {
      const parent = await client.query(
        `select id from quote_item_artworks
         where tenant_id = $1 and quote_id = $2 and quote_item_id = $3 and id = $4 and is_active = true
         limit 1`,
        [tenantId, quoteId, quoteItemId, input.parentArtworkId]
      );
      if (!parent.rows[0]) throw new Error("A arte original do retoque não foi encontrada.");
    }

    const result = await client.query<QuoteItemArtworkRow>(
      `
        insert into quote_item_artworks (
          id,
          tenant_id,
          quote_id,
          quote_item_id,
          artwork_name,
          file_name,
          mime_type,
          file_size,
          data_url,
          storage_path,
          created_by,
          source_kind,
          parent_artwork_id,
          production_quantity
        )
        values (coalesce($14::uuid, gen_random_uuid()), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12,
          coalesce($13, (select production_quantity from quote_item_artworks where id = $12)))
        returning id, quote_item_id, artwork_name, file_name, mime_type, file_size,
                  data_url, storage_path, source_kind, parent_artwork_id, production_quantity
      `,
      [
        tenantId,
        quoteId,
        quoteItemId,
        clean(input.artworkName),
        artworkFile.fileName,
        artworkFile.mimeType,
        artworkFile.fileSize,
        input.storagePath ? null : artworkFile.dataUrl,
        input.storagePath ?? `quotes/${quoteId}/items/${quoteItemId}/${artworkFile.fileName}`,
        userId,
        input.sourceKind ?? "upload",
        input.parentArtworkId ?? null,
        input.productionQuantity ?? null,
        input.studioTransfer?.operationId ?? null
      ]
    );
    const artwork = result.rows[0];
    if (input.sourceKind === "retouch" && input.parentArtworkId) {
      await client.query(
        `update quote_item_artworks set is_active = false
         where tenant_id = $1 and quote_id = $2 and quote_item_id = $3 and id = $4`,
        [tenantId, quoteId, quoteItemId, input.parentArtworkId]
      );
    }

    await recordQuoteArtworkEdit(client, {
      tenantId,
      userId,
      quoteId,
      quoteItemId,
      action: "quotes.artwork.add",
      reason: input.sourceKind === "retouch" ? "Retoque salvo como nova versão da arte." : "Imagem de arte adicionada ao item.",
      before: currentResult.rows,
      after: [...currentResult.rows, artworkMetadata(artwork)]
    });

    return artwork;
  });
}

export async function restoreQuoteItemArtworkVersion(userId: string, tenantId: string, quoteId: string, quoteItemId: string, artworkId: string) {
  return withTenantContext(userId, tenantId, async (client) => {
    await assertQuoteArtworkEditable(client, tenantId, quoteId, quoteItemId);
    const current = await client.query<{
      id: string; parent_artwork_id: string | null; source_kind: string; is_active: boolean;
      storage_path: string | null; prepared_storage_path: string | null;
    }>(
      `select id, parent_artwork_id, source_kind, is_active, storage_path, prepared_storage_path
       from quote_item_artworks
       where tenant_id = $1 and quote_id = $2 and quote_item_id = $3 and id = $4
       for update`, [tenantId, quoteId, quoteItemId, artworkId]
    );
    const artwork = current.rows[0];
    if (!artwork || !artwork.is_active || artwork.source_kind !== "retouch" || !artwork.parent_artwork_id) throw new Error("Esta arte não possui uma versão anterior que possa ser restaurada.");
    const restored = await client.query<{ id: string }>(
      `update quote_item_artworks set is_active = true
       where tenant_id = $1 and quote_id = $2 and quote_item_id = $3 and id = $4
       returning id`, [tenantId, quoteId, quoteItemId, artwork.parent_artwork_id]
    );
    if (!restored.rows[0]) throw new Error("A versão original não foi encontrada.");
    await client.query(`delete from quote_item_artworks where tenant_id = $1 and id = $2`, [tenantId, artwork.id]);
    await recordQuoteArtworkEdit(client, { tenantId, userId, quoteId, quoteItemId, action: "quotes.artwork.restore", reason: "Versão retocada descartada e arte anterior restaurada.", before: [{ id: artwork.id, parent_artwork_id: artwork.parent_artwork_id }], after: [{ id: artwork.parent_artwork_id, is_active: true }] });
    return { id: artwork.id, restoredArtworkId: artwork.parent_artwork_id, storagePath: artwork.storage_path, preparedStoragePath: artwork.prepared_storage_path };
  });
}

export async function deleteQuoteItemArtwork(
  userId: string,
  tenantId: string,
  quoteId: string,
  quoteItemId: string,
  artworkId: string
): Promise<Pick<QuoteItemArtworkRow, "id" | "file_name" | "mime_type" | "file_size" | "storage_path" | "prepared_storage_path"> | null> {
  return withTenantContext(userId, tenantId, async (client) => {
    await assertQuoteArtworkEditable(client, tenantId, quoteId, quoteItemId);
    const currentResult = await client.query<Pick<QuoteItemArtworkRow, "id" | "file_name" | "mime_type" | "file_size" | "storage_path" | "prepared_storage_path" | "parent_artwork_id" | "is_active">>(
      `
        select id, file_name, mime_type, file_size, storage_path, prepared_storage_path, parent_artwork_id, is_active
        from quote_item_artworks
        where tenant_id = $1 and quote_id = $2 and quote_item_id = $3
        order by created_at asc
        for update
      `,
      [tenantId, quoteId, quoteItemId]
    );
    const artwork = currentResult.rows.find((item) => item.id === artworkId);
    if (!artwork) return null;

    if (artwork.is_active && artwork.parent_artwork_id) {
      await client.query(
        `update quote_item_artworks set is_active = true
         where tenant_id = $1 and quote_id = $2 and quote_item_id = $3 and id = $4`,
        [tenantId, quoteId, quoteItemId, artwork.parent_artwork_id]
      );
    }

    await client.query(
      `
        delete from quote_item_artworks
        where tenant_id = $1 and quote_id = $2 and quote_item_id = $3 and id = $4
      `,
      [tenantId, quoteId, quoteItemId, artworkId]
    );

    await recordQuoteArtworkEdit(client, {
      tenantId,
      userId,
      quoteId,
      quoteItemId,
      action: "quotes.artwork.delete",
      reason: "Imagem de arte removida do item.",
      before: currentResult.rows,
      after: currentResult.rows.filter((item) => item.id !== artworkId)
    });

    return artwork;
  });
}

async function assertQuoteArtworkEditable(
  client: pg.PoolClient,
  tenantId: string,
  quoteId: string,
  quoteItemId: string
) {
  const result = await client.query<{
    status: QuoteStatus;
    external_olist_invoice_id: string | null;
    public_accepted_at: string | null;
    edit_reopened_at: string | null;
    edit_relocked_at: string | null;
  }>(
    `
      select
        q.status,
        to_jsonb(q)->>'external_olist_invoice_id' as external_olist_invoice_id,
        to_jsonb(q)->>'public_accepted_at' as public_accepted_at,
        to_jsonb(q)->>'edit_reopened_at' as edit_reopened_at,
        to_jsonb(q)->>'edit_relocked_at' as edit_relocked_at
      from quotes q
      join quote_items qi on qi.quote_id = q.id and qi.tenant_id = q.tenant_id
      where q.tenant_id = $1 and q.id = $2 and qi.id = $3
      for update of q, qi
    `,
    [tenantId, quoteId, quoteItemId]
  );
  const quote = result.rows[0];
  if (!quote) throw new Error("Item do orçamento não encontrado.");
  if (quote.external_olist_invoice_id) throw new Error("Orçamento com nota fiscal Olist não pode ser editado.");
  if ((quote.public_accepted_at || quote.status === "accepted") && !isQuoteAdministrativeEditingOpen({ editReopenedAt: quote.edit_reopened_at, editRelockedAt: quote.edit_relocked_at })) {
    throw new Error("Orçamento aceito pelo cliente está fechado para edição.");
  }
}

export async function setQuoteAdministrativeEditing(input: {
  userId: string;
  tenantId: string;
  quoteId: string;
  action: "reopen" | "lock";
  reason?: string | null;
}) {
  return withTenantContext(input.userId, input.tenantId, async (client) => {
    const current = await client.query<{
      id: string; status: QuoteStatus; public_accepted_at: string | null;
      external_olist_invoice_id: string | null;
    }>(
      `select id, status, to_jsonb(quotes)->>'public_accepted_at' as public_accepted_at,
              to_jsonb(quotes)->>'external_olist_invoice_id' as external_olist_invoice_id
       from quotes where tenant_id = $1 and id = $2 for update`,
      [input.tenantId, input.quoteId]
    );
    const quote = current.rows[0];
    if (!quote) throw new Error("Orçamento não encontrado.");
    if (!quote.public_accepted_at && quote.status !== "accepted") throw new Error("Somente um orçamento aceito precisa ser reaberto.");
    if (quote.external_olist_invoice_id) throw new Error("Orçamento com nota fiscal Olist não pode ser reaberto para edição.");
    if (input.action === "reopen" && !input.reason?.trim()) throw new Error("Informe o motivo da reabertura.");

    await client.query(
      input.action === "reopen"
        ? `update quotes set edit_reopened_at = now(), edit_reopened_by = $3,
             edit_reopened_reason = $4, edit_relocked_at = null, updated_at = now()
           where tenant_id = $1 and id = $2`
        : `update quotes set edit_relocked_at = now(), updated_at = now()
           where tenant_id = $1 and id = $2`,
      input.action === "reopen"
        ? [input.tenantId, input.quoteId, input.userId, input.reason?.trim()]
        : [input.tenantId, input.quoteId]
    );
    await client.query(
      `insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
       values ($1, $2, $3, 'quote', $4, $5)`,
      [input.tenantId, input.userId, input.action === "reopen" ? "quotes.edit_reopen" : "quotes.edit_relock", input.quoteId,
        JSON.stringify({ reason: input.action === "reopen" ? input.reason?.trim() : null, publicAcceptancePreserved: true })]
    );
    return { id: input.quoteId, action: input.action };
  });
}

export async function assertQuoteCanBeEdited(userId: string, tenantId: string, quoteId: string) {
  return withTenantContext(userId, tenantId, async (client) => {
    const result = await client.query<{
      status: QuoteStatus; public_accepted_at: string | null; edit_reopened_at: string | null;
      edit_relocked_at: string | null; external_olist_invoice_id: string | null;
    }>(
      `select status, to_jsonb(quotes)->>'public_accepted_at' as public_accepted_at,
              to_jsonb(quotes)->>'edit_reopened_at' as edit_reopened_at,
              to_jsonb(quotes)->>'edit_relocked_at' as edit_relocked_at,
              to_jsonb(quotes)->>'external_olist_invoice_id' as external_olist_invoice_id
       from quotes where tenant_id = $1 and id = $2 limit 1`,
      [tenantId, quoteId]
    );
    const quote = result.rows[0];
    if (!quote) throw new Error("Orçamento não encontrado.");
    if (quote.external_olist_invoice_id) throw new Error("Orçamento com nota fiscal Olist não pode ser editado.");
    if ((quote.public_accepted_at || quote.status === "accepted") && !isQuoteAdministrativeEditingOpen({ editReopenedAt: quote.edit_reopened_at, editRelockedAt: quote.edit_relocked_at })) {
      throw new Error("Orçamento aceito pelo cliente está fechado para edição.");
    }
    return true;
  });
}

async function recordQuoteArtworkEdit(
  client: pg.PoolClient,
  input: {
    tenantId: string;
    userId: string;
    quoteId: string;
    quoteItemId: string;
    action: "quotes.artwork.add" | "quotes.artwork.delete" | "quotes.artwork.restore";
    reason: string;
    before: unknown;
    after: unknown;
  }
) {
  await client.query(
    `
      insert into quote_edit_logs (
        tenant_id, quote_id, edited_by, reason, before_snapshot, after_snapshot
      )
      values ($1, $2, $3, $4, $5, $6)
    `,
    [
      input.tenantId,
      input.quoteId,
      input.userId,
      input.reason,
      JSON.stringify({ quoteItemId: input.quoteItemId, artworks: input.before }),
      JSON.stringify({ quoteItemId: input.quoteItemId, artworks: input.after })
    ]
  );
  await client.query(
    `
      insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
      values ($1, $2, $3, 'quote', $4, $5)
    `,
    [
      input.tenantId,
      input.userId,
      input.action,
      input.quoteId,
      JSON.stringify({ quoteItemId: input.quoteItemId })
    ]
  );
}

function artworkMetadata(artwork: QuoteItemArtworkRow) {
  return {
    id: artwork.id,
    file_name: artwork.file_name,
    mime_type: artwork.mime_type,
    file_size: artwork.file_size
  };
}

export type UpdateQuoteCustomerDeliveryInput = {
  name: string;
  document?: string | null;
  email?: string | null;
  phone?: string | null;
  postalCode?: string | null;
  addressLine?: string | null;
  addressNumber?: string | null;
  addressComplement?: string | null;
  district?: string | null;
  city?: string | null;
  state?: string | null;
  attentionTo?: string | null;
  sourceOlistExternalId?: string | null;
};

export async function updateQuoteCustomerDelivery(
  userId: string,
  tenantId: string,
  quoteId: string,
  input: UpdateQuoteCustomerDeliveryInput
) {
  return withTenantContext(userId, tenantId, async (client) => {
    const quoteResult = await client.query<{
      customer_id: string | null;
      external_olist_invoice_id: string | null;
      delivery_attention_to: string | null;
      status: string;
      public_accepted_at: string | null;
      edit_reopened_at: string | null;
      edit_relocked_at: string | null;
    }>(
      `
        select
          customer_id,
          status,
          to_jsonb(quotes)->>'public_accepted_at' as public_accepted_at,
          to_jsonb(quotes)->>'edit_reopened_at' as edit_reopened_at,
          to_jsonb(quotes)->>'edit_relocked_at' as edit_relocked_at,
          to_jsonb(quotes)->>'external_olist_invoice_id' as external_olist_invoice_id,
          to_jsonb(quotes)->>'delivery_attention_to' as delivery_attention_to
        from quotes
        where tenant_id = $1 and id = $2
        for update
      `,
      [tenantId, quoteId]
    );
    const quote = quoteResult.rows[0];
    if (!quote) return null;
    if (!quote.customer_id) throw new Error("Este orçamento não possui um cliente local para atualizar.");
    if (quote.external_olist_invoice_id) {
      throw new Error("Os dados de entrega não podem ser alterados após a emissão da nota fiscal.");
    }
    if ((quote.public_accepted_at || quote.status === "accepted") && !isQuoteAdministrativeEditingOpen({ editReopenedAt: quote.edit_reopened_at, editRelockedAt: quote.edit_relocked_at })) {
      throw new Error("Orçamento aceito pelo cliente está fechado para edição.");
    }

    const beforeResult = await client.query(
      `
        select
          name,
          document,
          email,
          phone,
          postal_code,
          address_line,
          address_number,
          address_complement,
          district,
          city,
          state,
          external_olist_id
        from customers
        where tenant_id = $1 and id = $2
        for update
      `,
      [tenantId, quote.customer_id]
    );
    if (!beforeResult.rows[0]) throw new Error("Cliente do orçamento não encontrado.");
    if (input.sourceOlistExternalId && beforeResult.rows[0].external_olist_id !== input.sourceOlistExternalId) {
      throw new Error("O cliente Olist vinculado mudou. Recarregue o orçamento e importe os dados novamente.");
    }

    const customerResult = await client.query(
      `
        update customers
        set name = $3,
            document = $4,
            email = $5,
            phone = $6,
            postal_code = $7,
            address_line = $8,
            address_number = $9,
            address_complement = $10,
            district = $11,
            city = $12,
            state = $13,
            updated_at = now()
        where tenant_id = $1 and id = $2
        returning
          id,
          name,
          document,
          email,
          phone,
          postal_code,
          address_line,
          address_number,
          address_complement,
          district,
          city,
          state,
          external_olist_id
      `,
      [
        tenantId,
        quote.customer_id,
        input.name.trim(),
        clean(input.document),
        clean(input.email)?.toLowerCase() ?? null,
        clean(input.phone),
        clean(input.postalCode),
        clean(input.addressLine),
        clean(input.addressNumber),
        clean(input.addressComplement),
        clean(input.district),
        clean(input.city),
        clean(input.state)?.toUpperCase() ?? null
      ]
    );

    const attentionTo = clean(input.attentionTo);
    await client.query(
      `
        update quotes
        set delivery_attention_to = $3,
            updated_at = now()
        where tenant_id = $1 and id = $2
      `,
      [tenantId, quoteId, attentionTo]
    );

    const beforeCustomer = beforeResult.rows[0] as Record<string, unknown>;
    const afterCustomer = customerResult.rows[0] as Record<string, unknown>;
    const changedFields = Object.keys(afterCustomer).filter(
      (key) => key !== "id" && key !== "external_olist_id" && beforeCustomer[key] !== afterCustomer[key]
    );

    await client.query(
      `
        insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
        values ($1, $2, 'quotes.customer_delivery_update', 'quote', $3, $4)
      `,
      [
        tenantId,
        userId,
        quoteId,
        JSON.stringify({
          customerId: quote.customer_id,
          changedFields,
          attentionToChanged: quote.delivery_attention_to !== attentionTo,
          sourceOlistExternalId: input.sourceOlistExternalId ?? null
        })
      ]
    );

    return {
      customer: customerResult.rows[0],
      deliveryAttentionTo: attentionTo
    };
  });
}

async function createCompositeQuoteWithClient(
  client: pg.PoolClient,
  userId: string,
  tenantId: string,
  input: CreateQuoteInput
) {
  const quoteItems = input.items ?? [];
  const variantIds = Array.from(new Set(quoteItems.map((item) => item.productVariantId)));
  if (variantIds.length === 0) throw new Error("At least one quote item is required.");

  const platform = await findPlatformRule(client, tenantId, input.platformRuleId);
  const variants = await findVariantsForQuote(client, tenantId, input.platformRuleId, variantIds);
  const variantMap = new Map(variants.map((variant) => [variant.variant_id, variant]));

  const calculationItems: CompositeQuoteInputItem[] = quoteItems.map((item, index) => {
    const variant = variantMap.get(item.productVariantId);
    if (!variant) throw new Error("Product variant not found.");
    if (!variant.anchors) throw new Error("Active pricing curve not found.");
    if (getManualUnitPrice(item) !== null && !clean(item.manualPriceReason)) {
      throw new Error("Informe o motivo da alteração manual de preço.");
    }

    return {
      id: String(index + 1),
      productVariantId: variant.variant_id,
      description: `${variant.product_name} - ${variant.variant_name}`,
      artworkName: clean(item.artworkName) ?? `Arte ${index + 1}`,
      quantity: item.quantity,
      unitCost: Number(variant.unit_cost),
      curve: resolveQuotePricingCurve(item.pricingCurve, variant.curve_mode, variant.anchors)
    };
  });

  const effectivePlatform = buildEffectivePlatform(input, platform);

  const calculation = calculateCompositeQuote({
    items: calculationItems,
    platform: effectivePlatform,
    pricingRule: input.pricingRule ?? "per_art_average"
  });
  const adjustedCalculation = applyManualCompositePrices(calculation, quoteItems, effectivePlatform);

  const customerId = await resolveQuoteCustomer(client, tenantId, input);
  const validDays = Math.max(1, Math.min(90, input.validDays ?? 7));
  const shippingTotal = Math.max(0, input.shippingTotal ?? 0);
  const grandTotal = adjustedCalculation.subtotal + shippingTotal;
  const pixPaymentSnapshot = await resolveTenantPixPaymentSnapshot(client, tenantId, input.includePixPayment);
  const quoteResult = await client.query<{ id: string }>(
    `
      insert into quotes (
        tenant_id,
        customer_id,
        created_by,
        status,
        valid_until,
        subtotal,
        shipping_total,
        discount_total,
        grand_total,
        margin_amount,
        margin_percent,
        notes,
        pix_payment_snapshot
      )
      values (
        $1,
        $2,
        $3,
        'draft',
        current_date + $4::int,
        $5,
        $6,
        0,
        $7,
        $8,
        $9,
        $10,
        $11
      )
      returning id
    `,
    [
      tenantId,
      customerId,
      userId,
      validDays,
      adjustedCalculation.subtotal,
      shippingTotal,
      grandTotal,
      adjustedCalculation.profit,
      adjustedCalculation.marginPercent,
      input.notes || null,
      pixPaymentSnapshot ? JSON.stringify(pixPaymentSnapshot) : null
    ]
  );
  const quoteId = quoteResult.rows[0].id;
  await insertQuotePaymentTerm(client, tenantId, userId, quoteId, input.paymentTerm);

  for (const item of adjustedCalculation.items) {
    const sourceItem = quoteItems[Number(item.id) - 1];
    const manualUnitPrice = getManualUnitPrice(sourceItem);
    const hasManualUnitPrice = manualUnitPrice !== null && Math.abs(manualUnitPrice - item.curveFinalUnitPrice) >= 0.0001;
    const manualPriceReason = hasManualUnitPrice
      ? clean(sourceItem?.manualPriceReason) ?? "Preço ajustado manualmente na bandeja do precificador."
      : null;
    const quoteItemResult = await client.query<{ id: string }>(
      `
        insert into quote_items (
          tenant_id,
          quote_id,
          product_variant_id,
          description,
          quantity,
          unit_price,
          total_price,
          artwork_name,
          pricing_rule,
          pricing_group_key,
          reference_quantity,
          base_unit_price,
          manual_unit_price,
          manual_price_reason,
          manual_price_changed_by,
          manual_price_changed_at
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, case when $13::boolean then $15::uuid else null::uuid end, case when $13::boolean then now() else null end)
        returning id
      `,
      [
        tenantId,
        quoteId,
        item.productVariantId,
        item.description,
        item.quantity,
        item.finalUnitPrice,
        item.subtotal,
        item.artworkName,
        item.pricingRule,
        item.pricingGroupKey,
        item.referenceQuantity,
        item.baseUnitPrice,
        hasManualUnitPrice,
        manualPriceReason,
        userId
      ]
    );
    await insertQuoteItemArtwork(client, tenantId, userId, quoteId, quoteItemResult.rows[0].id, {
      artworkName: item.artworkName,
      artworkFile: sourceItem?.artworkFile ?? null
    });
  }

  await client.query(
    `
      insert into quote_calculation_snapshots (tenant_id, quote_id, snapshot)
      values ($1, $2, $3)
    `,
    [
      tenantId,
      quoteId,
      JSON.stringify({
        kind: "composite_quote",
        request: input,
        platform,
        effectivePlatform,
        calculation: adjustedCalculation
      })
    ]
  );

  const manualAdjustments = adjustedCalculation.items
    .filter((item) => item.manualUnitPrice)
    .map((item) => ({
      productVariantId: item.productVariantId,
      description: item.description,
      artworkName: item.artworkName,
      quantity: item.quantity,
      curveUnitPrice: item.curveFinalUnitPrice,
      manualUnitPrice: item.finalUnitPrice,
      curveTotal: item.curveSubtotal,
      manualTotal: item.subtotal,
      reason: item.manualPriceReason
    }));

  if (manualAdjustments.length > 0) {
    await client.query(
      `
        insert into quote_edit_logs (
          tenant_id,
          quote_id,
          edited_by,
          reason,
          before_snapshot,
          after_snapshot
        )
        values ($1, $2, $3, $4, $5, $6)
      `,
      [
        tenantId,
        quoteId,
        userId,
        "Preço manual definido na bandeja do precificador.",
        JSON.stringify({
          kind: "quote_creation_curve_prices",
          items: manualAdjustments.map((item) => ({
            ...item,
            unitPrice: item.curveUnitPrice,
            totalPrice: item.curveTotal
          }))
        }),
        JSON.stringify({
          kind: "quote_creation_manual_prices",
          items: manualAdjustments.map((item) => ({
            ...item,
            unitPrice: item.manualUnitPrice,
            totalPrice: item.manualTotal
          }))
        })
      ]
    );
  }

  await client.query(
    `
      insert into audit_logs (tenant_id, actor_user_id, action, entity_type, entity_id, metadata)
      values ($1, $2, 'quotes.create_composite', 'quote', $3, $4)
    `,
    [
      tenantId,
      userId,
      quoteId,
      JSON.stringify({
        itemCount: adjustedCalculation.items.length,
        pricingRule: input.pricingRule,
        manualPriceAdjustments: manualAdjustments.length
      })
    ]
  );

  return { id: quoteId, calculation: adjustedCalculation };
}

async function resolveTenantPixPaymentSnapshot(
  client: pg.PoolClient,
  tenantId: string,
  include = false
): Promise<PixPaymentSnapshot | null> {
  if (!include) return null;

  const result = await client.query<{
    pix_key_type: PixKeyType | null;
    pix_key: string | null;
    pix_beneficiary_name: string | null;
  }>(
    `select pix_key_type, pix_key, pix_beneficiary_name from tenants where id = $1 limit 1`,
    [tenantId]
  );
  const tenant = result.rows[0];
  if (!tenant?.pix_key_type || !tenant.pix_key) {
    throw new Error("Cadastre uma chave Pix em Configurações > Geral antes de incluí-la no orçamento.");
  }

  return buildPixPaymentSnapshot({
    keyType: tenant.pix_key_type,
    key: tenant.pix_key,
    beneficiaryName: tenant.pix_beneficiary_name
  });
}

async function insertQuoteItemArtwork(
  client: pg.PoolClient,
  tenantId: string,
  userId: string,
  quoteId: string,
  quoteItemId: string,
  input: { artworkName?: string | null; artworkFile?: QuoteArtworkFileInput | null }
) {
  const artworkFile = normalizeArtworkFile(input.artworkFile);
  if (input.artworkFile && !artworkFile) {
    throw Object.assign(new Error("O arquivo de uma das artes é inválido. Anexe a imagem novamente antes de criar o orçamento."), { code: "invalid_artwork" });
  }
  if (!artworkFile) return;

  await client.query(
    `
      insert into quote_item_artworks (
        tenant_id,
        quote_id,
        quote_item_id,
        artwork_name,
        file_name,
        mime_type,
        file_size,
        data_url,
        storage_path,
        created_by
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `,
    [
      tenantId,
      quoteId,
      quoteItemId,
      clean(input.artworkName),
      artworkFile.fileName,
      artworkFile.mimeType,
      artworkFile.fileSize,
      artworkFile.dataUrl,
      `quotes/${quoteId}/items/${quoteItemId}/${artworkFile.fileName}`,
      userId
    ]
  );
}

async function insertQuotePaymentTerm(
  client: pg.PoolClient,
  tenantId: string,
  userId: string,
  quoteId: string,
  input: QuotePaymentTermInput | null | undefined
) {
  if (!input) return;
  const installments = normalizePaymentInstallments(input);
  const hasPayment =
    clean(input.paymentMethodExternalId) ||
    clean(input.receivingMethodExternalId) ||
    clean(input.categoryExternalId) ||
    installments.length > 0;
  if (!hasPayment) return;

  const termResult = await client.query<{ id: string }>(
    `
      insert into quote_payment_terms (
        tenant_id,
        quote_id,
        payment_method_external_id,
        payment_method_name,
        receiving_method_external_id,
        receiving_method_name,
        category_external_id,
        category_name,
        installments_count,
        notes,
        created_by
      )
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      on conflict (tenant_id, quote_id) do update
        set payment_method_external_id = excluded.payment_method_external_id,
            payment_method_name = excluded.payment_method_name,
            receiving_method_external_id = excluded.receiving_method_external_id,
            receiving_method_name = excluded.receiving_method_name,
            category_external_id = excluded.category_external_id,
            category_name = excluded.category_name,
            installments_count = excluded.installments_count,
            notes = excluded.notes,
            updated_at = now()
      returning id
    `,
    [
      tenantId,
      quoteId,
      clean(input.paymentMethodExternalId),
      clean(input.paymentMethodName),
      clean(input.receivingMethodExternalId),
      clean(input.receivingMethodName),
      clean(input.categoryExternalId),
      clean(input.categoryName),
      installments.length || Math.max(1, Math.min(24, input.installmentsCount ?? 1)),
      clean(input.notes),
      userId
    ]
  );
  const termId = termResult.rows[0].id;
  await client.query("delete from quote_payment_installments where tenant_id = $1 and quote_payment_term_id = $2", [tenantId, termId]);

  for (const installment of installments) {
    await client.query(
      `
        insert into quote_payment_installments (
          tenant_id,
          quote_payment_term_id,
          installment_number,
          due_date,
          days,
          amount,
          notes,
          payment_method_external_id,
          payment_method_name,
          receiving_method_external_id,
          receiving_method_name
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      `,
      [
        tenantId,
        termId,
        installment.installmentNumber,
        clean(installment.dueDate),
        installment.days ?? null,
        installment.amount,
        clean(installment.notes),
        clean(installment.paymentMethodExternalId ?? input.paymentMethodExternalId),
        clean(installment.paymentMethodName ?? input.paymentMethodName),
        clean(installment.receivingMethodExternalId ?? input.receivingMethodExternalId),
        clean(installment.receivingMethodName ?? input.receivingMethodName)
      ]
    );
  }
}

function applyManualCompositePrices(
  calculation: CompositeQuoteCalculation,
  sourceItems: NonNullable<CreateQuoteInput["items"]>,
  platform: Parameters<typeof calculatePlatformCosts>[1]
) {
  const items = calculation.items.map((item) => {
    const sourceItem = sourceItems[Number(item.id) - 1];
    const manualUnitPrice = getManualUnitPrice(sourceItem);
    const curveFinalUnitPrice = item.finalUnitPrice;
    const curveSubtotal = item.subtotal;
    const hasManualUnitPrice = manualUnitPrice !== null && Math.abs(manualUnitPrice - curveFinalUnitPrice) >= 0.0001;
    const finalUnitPrice = roundMoney(hasManualUnitPrice ? manualUnitPrice : curveFinalUnitPrice);
    const subtotal = roundMoney(finalUnitPrice * item.quantity);
    const costOfGoodsTotal = item.unitCost * item.quantity;

    return {
      ...item,
      curveFinalUnitPrice,
      curveSubtotal,
      finalUnitPrice,
      subtotal,
      costOfGoodsTotal,
      profit: subtotal - costOfGoodsTotal,
      manualUnitPrice: hasManualUnitPrice,
      manualPriceReason: hasManualUnitPrice
        ? clean(sourceItem?.manualPriceReason) ?? "Preço ajustado manualmente na bandeja do precificador."
        : null
    };
  });

  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.subtotal, 0));
  const costOfGoodsTotal = items.reduce((sum, item) => sum + item.costOfGoodsTotal, 0);
  const { commissionTotal, fixedFeeTotal, sellerShippingTotal } = calculatePlatformCosts(subtotal, platform);
  const totalCost = costOfGoodsTotal + commissionTotal + fixedFeeTotal + sellerShippingTotal;
  const profit = subtotal - totalCost;

  return {
    ...calculation,
    items,
    subtotal,
    commissionTotal,
    fixedFeeTotal,
    sellerShippingTotal,
    costOfGoodsTotal,
    totalCost,
    profit,
    marginPercent: subtotal > 0 ? (profit / subtotal) * 100 : 0
  };
}

function normalizePaymentInstallments(input: QuotePaymentTermInput) {
  return (input.installments ?? [])
    .slice(0, 24)
    .map((installment, index) => ({
      installmentNumber: Math.max(1, Math.trunc(installment.installmentNumber || index + 1)),
      dueDate: clean(installment.dueDate),
      days: installment.days === null || installment.days === undefined ? null : Math.max(0, Math.trunc(installment.days)),
      amount: Math.max(0, Number(Number(installment.amount).toFixed(2))),
      notes: clean(installment.notes),
      paymentMethodExternalId: clean(installment.paymentMethodExternalId),
      paymentMethodName: clean(installment.paymentMethodName),
      receivingMethodExternalId: clean(installment.receivingMethodExternalId),
      receivingMethodName: clean(installment.receivingMethodName)
    }))
    .filter((installment) => installment.amount >= 0);
}

function getManualUnitPrice(item: NonNullable<CreateQuoteInput["items"]>[number] | undefined) {
  if (!item || item.manualUnitPrice === null || item.manualUnitPrice === undefined) return null;
  const value = Number(item.manualUnitPrice);
  if (!Number.isFinite(value)) return null;
  return roundMoney(clampNumber(value, 0, 100000, 0));
}

function normalizeArtworkFile(file: QuoteArtworkFileInput | null | undefined): QuoteArtworkFileInput | null {
  if (!file) return null;
  const fileName = clean(file.fileName)?.slice(0, 180);
  const mimeType = clean(file.mimeType)?.toLowerCase();
  const fileSize = Number(file.fileSize);
  const dataUrl = clean(file.dataUrl);
  const allowedTypes = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "application/pdf"]);

  if (!fileName || !mimeType || !dataUrl) return null;
  if (!allowedTypes.has(mimeType)) return null;
  if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 5 * 1024 * 1024) return null;
  if (!dataUrl.startsWith(`data:${mimeType};base64,`)) return null;

  return {
    fileName: fileName.replace(/[^\w.\- ()[\]{}@]+/g, "_"),
    mimeType,
    fileSize,
    dataUrl
  };
}

function groupArtworksByItem(rows: QuoteItemArtworkRow[]) {
  const grouped = new Map<string, QuoteItemArtworkRow[]>();
  for (const row of rows) {
    const current = grouped.get(row.quote_item_id) ?? [];
    current.push(row);
    grouped.set(row.quote_item_id, current);
  }
  return grouped;
}

async function resolveQuoteCustomer(client: pg.PoolClient, tenantId: string, input: CreateQuoteInput) {
  let customerId = input.customerId || null;
  const externalOlistId = clean(input.customerExternalOlistId);
  if (!customerId && input.customerName) {
    const customerResult = await client.query<{ id: string }>(
      `
        insert into customers (
          tenant_id,
          name,
          document,
          email,
          phone,
          postal_code,
          address_line,
          address_number,
          address_complement,
          district,
          city,
          state,
          external_olist_id
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        returning id
      `,
      [
        tenantId,
        input.customerName,
        clean(input.customerDocument),
        clean(input.customerEmail),
        clean(input.customerPhone),
        clean(input.customerPostalCode),
        clean(input.customerAddressLine),
        clean(input.customerAddressNumber),
        clean(input.customerAddressComplement),
        clean(input.customerDistrict),
        clean(input.customerCity),
        clean(input.customerState)?.toUpperCase() ?? null,
        externalOlistId
      ]
    );
    customerId = customerResult.rows[0].id;
  }

  if (customerId && externalOlistId) {
    await client.query(
      `
        update customers
        set external_olist_id = $3,
            updated_at = now()
        where tenant_id = $1
          and id = $2
          and (external_olist_id is null or external_olist_id <> $3)
      `,
      [tenantId, customerId, externalOlistId]
    );
  }

  return customerId;
}

async function findPlatformRule(client: pg.PoolClient, tenantId: string, platformRuleId: string) {
  const platformResult = await client.query<{
    id: string;
    key: string;
    name: string;
    commission_rate: string;
    fixed_fee: string;
    seller_shipping_cost: string;
    seller_shipping_threshold: string;
  }>(
    `
      select id, key, name, commission_rate, fixed_fee, seller_shipping_cost, seller_shipping_threshold
      from platform_rules
      where tenant_id = $1 and id = $2 and active = true
      limit 1
    `,
    [tenantId, platformRuleId]
  );

  const platform = platformResult.rows[0];
  if (!platform) throw new Error("Platform rule not found.");
  return platform;
}

function buildEffectivePlatform(
  input: CreateQuoteInput,
  platform: {
    commission_rate: string;
    fixed_fee: string;
    seller_shipping_cost: string;
    seller_shipping_threshold: string;
  }
) {
  const override = input.platformOverride ?? {};

  return {
    commissionRate:
      input.includeCommission === false
        ? 0
        : clampNumber(override.commissionRate, 0, 0.99, Number(platform.commission_rate)),
    fixedFee:
      input.includeFixedFee === false
        ? 0
        : clampNumber(override.fixedFee, 0, 100000, Number(platform.fixed_fee)),
    sellerShippingCost:
      input.includeSellerShipping === false
        ? 0
        : clampNumber(override.sellerShippingCost, 0, 100000, Number(platform.seller_shipping_cost)),
    sellerShippingThreshold: clampNumber(
      override.sellerShippingThreshold,
      0,
      100000,
      Number(platform.seller_shipping_threshold)
    )
  };
}

function clampNumber(value: number | undefined, min: number, max: number, fallback: number) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Number(value)));
}

async function findVariantsForQuote(
  client: pg.PoolClient,
  tenantId: string,
  platformRuleId: string,
  variantIds: string[]
) {
  const result = await client.query<{
    variant_id: string;
    variant_name: string;
    product_name: string;
    unit_cost: string;
    unit_weight_kg: string;
    curve_mode: PricingCurveMode | null;
    anchors: Record<string, string> | null;
  }>(
    `
      select
        v.id as variant_id,
        v.name as variant_name,
        p.name as product_name,
        v.unit_cost,
        v.unit_weight_kg,
        pc.mode as curve_mode,
        (
          select jsonb_object_agg(pa.quantity::text, pa.unit_price order by pa.quantity)
          from pricing_anchors pa
          where pa.pricing_curve_id = pc.id
            and pa.tenant_id = pc.tenant_id
        ) as anchors
      from product_variants v
      join products p on p.id = v.product_id and p.tenant_id = v.tenant_id
      left join lateral (
        select pc.*
        from pricing_curves pc
        where pc.product_variant_id = v.id
          and pc.tenant_id = v.tenant_id
          and pc.active = true
          and (pc.platform_rule_id = $3 or pc.platform_rule_id is null)
        order by case when pc.platform_rule_id = $3 then 0 else 1 end, pc.version desc, pc.created_at desc
        limit 1
      ) pc on true
      where v.tenant_id = $1
        and v.id = any($2::uuid[])
        and v.active = true
        and p.active = true
    `,
    [tenantId, variantIds, platformRuleId]
  );

  return result.rows;
}

async function findQuoteEditVariants(client: pg.PoolClient, tenantId: string, variantIds: string[]) {
  const uniqueVariantIds = Array.from(new Set(variantIds));
  const result = await client.query<{
    variant_id: string;
    variant_name: string;
    product_name: string;
    sku: string | null;
    external_olist_product_id: string | null;
    unit_cost: string;
  }>(
    `
      select
        v.id as variant_id,
        v.name as variant_name,
        p.name as product_name,
        v.sku,
        to_jsonb(v)->>'external_olist_product_id' as external_olist_product_id,
        v.unit_cost
      from product_variants v
      join products p on p.id = v.product_id and p.tenant_id = v.tenant_id
      where v.tenant_id = $1
        and v.id = any($2::uuid[])
        and v.active = true
        and p.active = true
    `,
    [tenantId, uniqueVariantIds]
  );

  return result.rows;
}

function mapCurve(mode: PricingCurveMode | null, anchors: Record<string, string>): PricingCurve {
  return {
    mode: mode ?? "interpolated",
    points: Object.entries(anchors)
      .map(([quantity, unitPrice]) => ({
        quantity: Number(quantity),
        unitPrice: Number(unitPrice)
      }))
      .sort((a, b) => a.quantity - b.quantity)
  };
}

function resolveQuotePricingCurve(
  inputCurve: PricingCurve | undefined,
  fallbackMode: PricingCurveMode | null,
  fallbackAnchors: Record<string, string>
): PricingCurve {
  if (!inputCurve) return mapCurve(fallbackMode, fallbackAnchors);

  const points = normalizePricingCurvePoints(inputCurve.points)
    .filter((point) => Number.isFinite(point.quantity) && Number.isFinite(point.unitPrice))
    .slice(0, 50);

  if (points.length === 0) return mapCurve(fallbackMode, fallbackAnchors);

  return {
    mode: inputCurve.mode === "step" ? "step" : "interpolated",
    points
  };
}

function clean(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed || null;
}

export async function rebalanceQuotePaymentInstallments(
  client: pg.PoolClient,
  tenantId: string,
  quoteId: string,
  grandTotal: number
) {
  const result = await client.query<{ id: string; amount: string }>(
    `select qpi.id, qpi.amount::text
     from quote_payment_installments qpi
     join quote_payment_terms qpt on qpt.id = qpi.quote_payment_term_id and qpt.tenant_id = qpi.tenant_id
     where qpi.tenant_id = $1 and qpt.quote_id = $2
     order by qpi.installment_number
     for update of qpi`,
    [tenantId, quoteId]
  );
  if (result.rows.length === 0) return;
  const currentTotal = result.rows.reduce((sum, row) => sum + Number(row.amount), 0);
  let allocated = 0;
  for (const [index, row] of result.rows.entries()) {
    const last = index === result.rows.length - 1;
    const amount = last
      ? roundMoney(grandTotal - allocated)
      : roundMoney(currentTotal > 0
        ? grandTotal * Number(row.amount) / currentTotal
        : grandTotal / result.rows.length);
    allocated = roundMoney(allocated + amount);
    await client.query(
      "update quote_payment_installments set amount = $3 where tenant_id = $1 and id = $2",
      [tenantId, row.id, Math.max(0, amount)]
    );
  }
}

function hashPublicToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
