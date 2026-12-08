import { after, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { requireWritableBilling } from "@/lib/billing/guard";
import { createQuote, listQuotes } from "@/repositories/quotes";
import { persistQuoteArtworksToStorage } from "@/services/artwork/persist-artworks";

const artworkFileSchema = z.object({
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(["image/png", "image/jpeg", "image/jpg", "image/webp", "application/pdf"]),
  fileSize: z.number().int().min(1).max(5 * 1024 * 1024),
  dataUrl: z.string().startsWith("data:").max(7_200_000)
});

const pricingCurveSchema = z.object({
  mode: z.enum(["interpolated", "step"]).optional().default("interpolated"),
  points: z.array(
    z.object({
      quantity: z.number().int().min(1).max(50000),
      unitPrice: z.number().min(0).max(100000)
    })
  ).min(1).max(50)
});

const quoteSchema = z.object({
  productVariantId: z.string().uuid().optional(),
  platformRuleId: z.string().uuid(),
  quantity: z.number().int().min(1).max(50000).optional(),
  pricingCurve: pricingCurveSchema.optional(),
  pricingRule: z.enum(["per_item", "per_art_average", "aggregate_total"]).optional(),
  items: z.array(
    z.object({
      productVariantId: z.string().uuid(),
      quantity: z.number().int().min(1).max(50000),
      artworkName: z.string().trim().max(120).optional().nullable(),
      pricingCurve: pricingCurveSchema.optional(),
      curveUnitPrice: z.number().min(0).max(100000).optional().nullable(),
      manualUnitPrice: z.number().min(0).max(100000).optional().nullable(),
      manualPriceReason: z.string().trim().max(500).optional().nullable(),
      artworkFile: artworkFileSchema.optional().nullable()
    })
  ).min(1).max(50).optional(),
  artworkName: z.string().trim().max(120).optional().nullable(),
  artworkFile: artworkFileSchema.optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  customerName: z.string().trim().min(2).optional().nullable(),
  customerDocument: z.string().trim().optional().nullable(),
  customerEmail: z.string().trim().email().optional().or(z.literal("")).nullable(),
  customerPhone: z.string().trim().optional().nullable(),
  customerPostalCode: z.string().trim().optional().nullable(),
  customerAddressLine: z.string().trim().optional().nullable(),
  customerAddressNumber: z.string().trim().optional().nullable(),
  customerAddressComplement: z.string().trim().optional().nullable(),
  customerDistrict: z.string().trim().optional().nullable(),
  customerCity: z.string().trim().optional().nullable(),
  customerState: z.string().trim().max(2).optional().nullable(),
  customerExternalOlistId: z.string().trim().max(80).optional().nullable(),
  shippingTotal: z.number().min(0).max(100000).optional(),
  includeCommission: z.boolean().optional(),
  includeFixedFee: z.boolean().optional(),
  includeSellerShipping: z.boolean().optional(),
  platformOverride: z.object({
    commissionRate: z.number().min(0).max(0.99).optional(),
    fixedFee: z.number().min(0).max(100000).optional(),
    sellerShippingCost: z.number().min(0).max(100000).optional(),
    sellerShippingThreshold: z.number().min(0).max(100000).optional()
  }).optional(),
  validDays: z.number().int().min(1).max(90).optional(),
  paymentTerm: z.object({
    paymentMethodExternalId: z.string().trim().max(80).optional().nullable(),
    paymentMethodName: z.string().trim().max(160).optional().nullable(),
    receivingMethodExternalId: z.string().trim().max(80).optional().nullable(),
    receivingMethodName: z.string().trim().max(160).optional().nullable(),
    categoryExternalId: z.string().trim().max(80).optional().nullable(),
    categoryName: z.string().trim().max(160).optional().nullable(),
    installmentsCount: z.number().int().min(1).max(24).optional().nullable(),
    notes: z.string().trim().max(600).optional().nullable(),
    installments: z.array(
      z.object({
        installmentNumber: z.number().int().min(1).max(24),
        dueDate: z.string().trim().optional().nullable(),
        days: z.number().int().min(0).max(3650).optional().nullable(),
        amount: z.number().min(0).max(1000000),
        notes: z.string().trim().max(300).optional().nullable(),
        paymentMethodExternalId: z.string().trim().max(80).optional().nullable(),
        paymentMethodName: z.string().trim().max(160).optional().nullable(),
        receivingMethodExternalId: z.string().trim().max(80).optional().nullable(),
        receivingMethodName: z.string().trim().max(160).optional().nullable()
      })
    ).min(1).max(24)
  }).optional().nullable(),
  includePixPayment: z.boolean().optional(),
  notes: z.string().trim().max(2000).optional().nullable()
});

export async function GET() {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });

  const quotes = await listQuotes(session.userId, session.tenantId);
  return NextResponse.json({ ok: true, quotes });
}

export async function POST(request: Request) {
  const debugId = randomUUID(), started = Date.now();
  let tenantId: string | undefined, userId: string | undefined, quoteId: string | undefined;
  let phase = "authentication", itemCount = 0, artworkCount = 0;
  const reply = (body: Record<string, unknown>, status: number) => NextResponse.json({ ...body, debugId }, { status, headers: { "x-debug-id": debugId } });
  console.info("Quote creation started.", { debugId, contentLength: request.headers.get("content-length") });
  try {
    const session = await getCurrentSession();
    if (!session) {
      console.warn("Quote creation denied.", { debugId, status: 401 });
      return reply({ ok: false, error: "Sua sessão expirou. Entre novamente para criar o orçamento." }, 401);
    }
    ({ tenantId, userId } = session);
    phase = "billing";
    const billingBlock = await requireWritableBilling(userId, tenantId);
    if (billingBlock) {
      console.warn("Quote creation blocked by billing.", { debugId, tenantId, status: billingBlock.status });
      return billingBlock;
    }

    phase = "validation";
    const body = await request.json().catch(() => null);
    const parsed = quoteSchema.safeParse(body);
    if (!parsed.success) {
      const fields = parsed.error.issues.map(issue => issue.path.join("."));
      console.warn("Quote creation validation failed.", { debugId, tenantId, fields });
      return reply({ ok: false, error: "Confira os dados do orçamento e os arquivos das artes antes de continuar.", details: parsed.error.flatten(), fields }, 400);
    }

    if (!parsed.data.customerId && !parsed.data.customerName) {
      console.warn("Quote creation validation failed.", { debugId, tenantId, fields: ["customerName"] });
      return reply({ ok: false, error: "Selecione um cliente ou informe seu nome." }, 400);
    }

    if (!parsed.data.items?.length && (!parsed.data.productVariantId || !parsed.data.quantity)) {
      console.warn("Quote creation validation failed.", { debugId, tenantId, fields: ["items"] });
      return reply({ ok: false, error: "Inclua ao menos um produto e sua quantidade no orçamento." }, 400);
    }

    const items = parsed.data.items ?? [parsed.data];
    itemCount = items.length;
    artworkCount = items.filter(item => item.artworkFile).length;
    phase = "transaction";
    console.info("Quote creation validated.", { debugId, tenantId, userId, itemCount, artworkCount, artworkBytes: items.reduce((sum, item) => sum + (item.artworkFile?.fileSize ?? 0), 0) });
    const quote = await createQuote(userId, tenantId, parsed.data);
    quoteId = quote.id;
    phase = "artwork_storage";
    try {
      if (artworkCount) {
        const savedUserId = userId, savedTenantId = tenantId, savedQuoteId = quote.id;
        after(async () => {
          try { await persistQuoteArtworksToStorage(savedUserId, savedTenantId, savedQuoteId); }
          catch (error) {
            console.error("Quote created; artwork database fallback retained.", { debugId, tenantId: savedTenantId, quoteId: savedQuoteId, phase: "artwork_storage", message: error instanceof Error ? error.message : "Erro desconhecido" });
          }
        });
      }
    } catch (error) {
      console.error("Quote artwork Storage scheduling failed; database fallback retained.", { debugId, tenantId, quoteId, phase, message: error instanceof Error ? error.message : "Erro desconhecido" });
    }
    console.info("Quote creation completed.", { debugId, tenantId, quoteId, itemCount, artworkCount, durationMs: Date.now() - started });
    return reply({ ok: true, quote }, 201);
  } catch (error) {
    const code = error && typeof error === "object" && "code" in error ? String(error.code) : undefined;
    const invalidArtwork = code === "invalid_artwork";
    console.error("Quote creation failed.", { debugId, tenantId, userId, quoteId, phase, itemCount, artworkCount, code, durationMs: Date.now() - started, message: error instanceof Error ? error.message : "Erro desconhecido", stack: error instanceof Error ? error.stack : undefined });
    return reply({ ok: false, error: invalidArtwork && error instanceof Error ? error.message : "Não foi possível salvar o orçamento. Os itens foram mantidos na bandeja. Tente novamente; se persistir, informe a referência à equipe." }, invalidArtwork ? 400 : 500);
  }
}
