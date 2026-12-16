// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { getPool } from "@/lib/db/client";
import { previewOrderInvoiceSync, applyOrderInvoiceSync } from "@/services/commerce/order-invoice-sync";
import { reviewOrderFiscal, changeOrderFiscal } from "@/services/commerce/order-fiscal";
import { buyerInvoicesForOrders } from "@/repositories/commerce-invoices";
import { commerceOlistRequest } from "@/services/commerce/olist-client";
import { testCommerceBilling } from "../fixtures/commerce-checkout";
vi.mock("@/services/commerce/olist-client", () => ({ commerceOlistRequest: vi.fn() }));

const url = process.env.INVOICE_SYNC_TEST_DATABASE_URL;
describe.skipIf(!url)("invoice sync SQL contracts in an isolated Postgres schema", () => {
  let admin: pg.Client, tenantId: string, orderId: string, buyerId: string, invoice: Record<string, unknown>;
  const schema = `invoice_sync_${randomUUID().replaceAll("-", "")}`;
  beforeAll(async () => {
    if (!url || new URL(url).hostname !== "127.0.0.1" || !new URL(url).pathname.startsWith("/commerce_test_invoice_sync_")) throw new Error("A dedicated local invoice-sync database is required.");
    admin = new pg.Client({ connectionString: url }); await admin.connect(); await admin.query(`create schema ${schema}`);
    globalThis.__pricingPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schema}`, max: 3 });
    // Focused contracts mirror the columns used by these services, including the
    // real jsonb/timestamptz representations returned by pg and to_jsonb().
    await getPool().query(`
      create table commerce_orders(id uuid primary key,tenant_id uuid,customer_id uuid,snapshot jsonb,total_cents int,payment_environment text,payment_status text,deleted_at timestamptz,cancelled_at timestamptz,updated_at timestamptz default now());
      create table commerce_olist_orders(tenant_id uuid,order_id uuid,customer_id text,sales_order_id text,invoice_id text,invoice_status int,invoice_number text,invoice_series text,invoice_key text,invoice_link text,status text,error_code text,last_error text,debug_id uuid,attempt_stage text,attempts int,authorization_requested_at timestamptz,email_requested_at timestamptz,expedition_id text,production_completed_at timestamptz,early_invoice_requested_at timestamptz,next_attempt_at timestamptz,updated_at timestamptz default now(),primary key(tenant_id,order_id));
      create table commerce_olist_settings(tenant_id uuid primary key,settings jsonb);
      create table commerce_olist_leases(lock_key text primary key,token uuid,expires_at timestamptz);
      create table commerce_order_events(id uuid default gen_random_uuid(),tenant_id uuid,order_id uuid,type text,metadata jsonb,created_at timestamptz default now());
    `);
  });
  afterAll(async () => {
    await globalThis.__pricingPool?.end(); globalThis.__pricingPool = undefined;
    if (admin) { await admin.query(`drop schema if exists ${schema} cascade`); await admin.end(); }
  });
  beforeEach(async () => {
    tenantId = randomUUID(); orderId = randomUUID(); buyerId = randomUUID();
    const billing = { ...testCommerceBilling, document: "11222333000181", personType: "J", stateRegistration: "110042490114" };
    const client = { id: 11, nome: billing.name, cpfCnpj: billing.document, inscricaoEstadual: billing.stateRegistration, situacao: "B", endereco: { uf: "SP" } };
    invoice = { id: 33, numero: "100", serie: "2", situacao: 6, chaveAcesso: "3".repeat(44), valor: 10, cliente: client };
    await getPool().query("insert into commerce_orders(id,tenant_id,customer_id,snapshot,total_cents,payment_environment,payment_status) values($1,$2,$3,$4,1000,'production','paid')", [orderId, tenantId, buyerId, JSON.stringify({ billing, address: null, delivery: "pickup", items: [] })]);
    await getPool().query(`insert into commerce_olist_orders(tenant_id,order_id,customer_id,sales_order_id,invoice_id,invoice_status,invoice_number,invoice_series,status,error_code,last_error,attempt_stage,attempts,authorization_requested_at,email_requested_at)
      values($1,$2,'11','22','33',5,'100','1','review','olist_review_required','A nota fiscal está rejeitada no Olist.','invoice_authorize',3,'2026-12-15T14:30:01.123Z','2026-12-15T14:30:01.123Z')`, [tenantId, orderId]);
    await getPool().query("insert into commerce_olist_settings(tenant_id,settings) values($1,'{\"enabled\":true}')", [tenantId]);
    vi.mocked(commerceOlistRequest).mockImplementation(async (_tenant, path, method = "GET") => {
      if (method !== "GET") throw new Error("No ERP mutations are permitted");
      if (path === "/notas/33") return structuredClone(invoice);
      if (path === "/notas/33/link") return { link: "https://erp.example.test/33" };
      if (path === "/contatos/11") return structuredClone(client);
      throw new Error(`Unexpected provider path ${path}`);
    });
  });
  it("commits invoice metadata, audit and buyer visibility across real timestamp representations", async () => {
    const before = await previewOrderInvoiceSync(tenantId, orderId);
    const result = await applyOrderInvoiceSync(tenantId, orderId, randomUUID(), { reviewToken: before.reviewToken, importBilling: false, note: "Atualização conforme a nota no Olist" });
    expect(result).toMatchObject({ updated: true, resumed: false, emitted: false });
    const saved = (await getPool().query("select * from commerce_olist_orders where tenant_id=$1 and order_id=$2", [tenantId, orderId])).rows[0];
    expect(saved).toMatchObject({ invoice_status: 6, invoice_id: "33", invoice_series: "2", invoice_key: "3".repeat(44), status: "waiting", attempt_stage: null });
    expect(saved.authorization_requested_at.toISOString()).toBe("2026-12-15T14:30:01.123Z");
    expect((await buyerInvoicesForOrders(tenantId, buyerId, [orderId])).get(orderId)?.label).toBe("Autorizada");
    expect((await buyerInvoicesForOrders(tenantId, randomUUID(), [orderId])).size).toBe(0);
    const audit = (await getPool().query("select metadata from commerce_order_events where tenant_id=$1 and order_id=$2", [tenantId, orderId])).rows[0].metadata;
    expect(audit).toMatchObject({ source: "olist", importedBilling: false, rejected_invoice_confirmed: true, authorization_attempts: 3, authorization_requested_at: "2026-12-15T14:30:01.123Z" });
    expect(audit.changes_encrypted).not.toContain("previousBilling");
  });
  it("preserves rejection proof across status synchronization and requires a separate confirmed resume", async () => {
    invoice.situacao = 1;
    const before = await previewOrderInvoiceSync(tenantId, orderId);
    await applyOrderInvoiceSync(tenantId, orderId, randomUUID(), { reviewToken: before.reviewToken, importBilling: false, note: "Nota corrigida e pendente no Olist" });
    const review = await reviewOrderFiscal(tenantId, orderId); expect(review.canResume).toBe(true);
    const marker = (await getPool().query("select status,attempt_stage from commerce_olist_orders where tenant_id=$1 and order_id=$2", [tenantId, orderId])).rows[0];
    expect(marker).toMatchObject({ status: "blocked", attempt_stage: "invoice_authorize" });
    await getPool().query("update commerce_olist_orders set attempts=4 where tenant_id=$1 and order_id=$2", [tenantId, orderId]);
    expect((await reviewOrderFiscal(tenantId, orderId)).canResume).toBe(false);
    await getPool().query("update commerce_olist_orders set attempts=3 where tenant_id=$1 and order_id=$2", [tenantId, orderId]);
    const fresh = await reviewOrderFiscal(tenantId, orderId);
    const resumed = await changeOrderFiscal(tenantId, orderId, randomUUID(), { action: "resume", reviewToken: fresh.reviewToken, note: "Retomada autorizada separadamente" });
    expect(resumed.resumed).toBe(true);
    const job = (await getPool().query("select status,attempt_stage,invoice_id from commerce_olist_orders where tenant_id=$1 and order_id=$2", [tenantId, orderId])).rows[0];
    expect(job).toMatchObject({ status: "pending", attempt_stage: null, invoice_id: "33" });
  });
});
