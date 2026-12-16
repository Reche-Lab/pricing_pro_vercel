// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ query: vi.fn(), request: vi.fn(), encrypted: vi.fn() }));
vi.mock("@/lib/db/client", () => ({ getPool: () => ({ query: mocks.query }) }));
vi.mock("@/repositories/commerce", () => ({ commerceTransaction: async (fn: (client: unknown) => unknown) => fn({ query: mocks.query }) }));
vi.mock("@/services/commerce/olist-client", () => ({ commerceOlistRequest: mocks.request }));
vi.mock("@/lib/crypto/secrets", () => ({ encryptTenantSecret: mocks.encrypted }));
import { readInvoiceSyncSnapshot, previewOrderInvoiceSync, applyOrderInvoiceSync } from "@/services/commerce/order-invoice-sync";
import { publicOrderInvoice, invoiceSyncActionSchema } from "@/domain/commerce/invoice-sync";
import { buyerInvoicesForOrders } from "@/repositories/commerce-invoices";
import type { CommerceOrder } from "@/repositories/commerce";
import type { CommerceOlistJob } from "@/domain/commerce/olist";
import { testCommerceBilling } from "../fixtures/commerce-checkout";

const key = "3".repeat(44), document = "11222333000181";
let order: CommerceOrder, job: CommerceOlistJob, invoice: Record<string, unknown>, events: Record<string, unknown>[], linkFailure: boolean;
beforeEach(() => {
  vi.clearAllMocks(); linkFailure = false; events = [];
  order = { id: "order", tenant_id: "tenant", total_cents: 1000, payment_environment: "production", payment_status: "paid", cancelled_at: null, deleted_at: null,
    snapshot: { billing: { ...testCommerceBilling, name: "Razão anterior", document, personType: "J", stateRegistration: "" }, address: { ...testCommerceBilling, name: "Destinatário" }, items: [{ name: "Chaveiro", totalCents: 1000 }] } } as unknown as CommerceOrder;
  job = { customer_id: "11", invoice_id: "33", sales_order_id: "22", invoice_status: 5, invoice_number: "100", invoice_series: "1", invoice_key: null, invoice_link: null, status: "review", attempt_stage: "invoice_authorize", authorization_requested_at: "previous", email_requested_at: "previous", error_code: "olist_review_required", last_error: "A nota fiscal está rejeitada no Olist." } as CommerceOlistJob;
  invoice = { id: 33, situacao: 6, numero: "100", serie: "2", chaveAcesso: key, valor: 10, cliente: { id: 11, cpfCnpj: document, nome: "Razão corrigida", inscricaoEstadual: "110.042.490.114", endereco: { uf: "SP" } } };
  mocks.encrypted.mockImplementation(value => `encrypted:${JSON.stringify(value)}`);
  mocks.query.mockImplementation(async (sql: string, args: unknown[] = []) => {
    if (sql.includes("select o.*,to_jsonb(j)")) return { rows: [{ ...structuredClone(order), job: structuredClone(job) }] };
    if (sql.startsWith("insert into commerce_olist_leases")) return { rowCount: 1 };
    if (sql.startsWith("select * from commerce_orders")) return { rows: [structuredClone(order)] };
    if (sql.startsWith("select * from commerce_olist_orders")) return { rows: [structuredClone(job)] };
    if (sql.startsWith("select lock_key")) return { rowCount: 2 };
    if (sql.startsWith("update commerce_orders")) { order.snapshot.billing = JSON.parse(String(args[2])); return { rowCount: 1 }; }
    if (sql.startsWith("update commerce_olist_orders")) {
      job = { ...job, invoice_status: args[2], invoice_number: args[3], invoice_series: args[4], invoice_key: args[5], invoice_link: args[6], status: args[7], error_code: args[8], last_error: args[9], attempt_stage: args[10] ? null : job.attempt_stage } as CommerceOlistJob;
      return { rowCount: 1 };
    }
    if (sql.startsWith("insert into commerce_order_events")) { events.push(JSON.parse(String(args[2]))); return { rowCount: 1 }; }
    if (sql.startsWith("delete from commerce_olist_leases")) return { rowCount: 2 };
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  mocks.request.mockImplementation(async (_tenant, path, method = "GET") => {
    if (method !== "GET") throw new Error("This flow must never write to the ERP");
    if (path === "/notas/33") return structuredClone(invoice);
    if (path === "/notas/33/link") { if (linkFailure) throw new Error("Document unavailable"); return { link: "https://erp.example.test/document/33" }; }
    throw new Error(`Unexpected ERP path: ${path}`);
  });
});
const read = () => readInvoiceSyncSnapshot(order, job, path => mocks.request("tenant", path));
describe("invoice source-of-truth comparison", () => {
  it("reads only the same invoice and document, compares fields, and does not change any record", async () => {
    const review = await read();
    expect(review.olist).toMatchObject({ status: 6, series: "2", key, link: "https://erp.example.test/document/33" });
    expect(review.billingDifferences).toEqual(["name", "stateRegistration"]); expect(review.canImportBilling).toBe(true);
    expect(job.invoice_status).toBe(5); expect(order.snapshot.billing!.name).toBe("Razão anterior"); expect(events).toHaveLength(0);
    expect(mocks.request.mock.calls.map(call => call[1])).toEqual(["/notas/33", "/notas/33/link"]);
  });
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])("recognizes Olist status %i without emission", async status => {
    invoice.situacao = String(status); const review = await read(); expect(review.olist.status).toBe(status);
    if (![6, 7].includes(status)) expect(review.olist.link).toBeNull();
  });
  it("validates invoice ID, linked customer, document, total and known status before importing", async () => {
    for (const patch of [{ id: 99 }, { cliente: { ...(invoice.cliente as object), id: 99 } }, { cliente: { ...(invoice.cliente as object), cpfCnpj: "27865757000102" } }, { valor: 12 }, { valor: null }, { situacao: 99 }]) {
      const before = structuredClone(invoice); Object.assign(invoice, patch); await expect(read()).rejects.toThrow(); invoice = before;
    }
    expect(events).toHaveLength(0);
  });
  it("handles CPF, absent IE, invalid IE and a different UF without assuming exemption", async () => {
    (invoice.cliente as Record<string, unknown>).inscricaoEstadual = "";
    expect((await read()).olistBilling.stateRegistration).toBe("");
    (invoice.cliente as Record<string, unknown>).inscricaoEstadual = "INVALID"; expect((await read()).canImportBilling).toBe(false);
    (invoice.cliente as Record<string, unknown>).inscricaoEstadual = "ISENTO"; (invoice.cliente as Record<string, unknown>).endereco = { uf: "RJ" }; expect((await read()).canImportBilling).toBe(false);
    order.snapshot.billing!.document = testCommerceBilling.document; (invoice.cliente as Record<string, unknown>).cpfCnpj = testCommerceBilling.document;
    expect((await read()).canImportBilling).toBe(false);
  });
  it("does not fail state synchronization when the document link is unavailable, and rejects unsafe URLs", async () => {
    linkFailure = true; invoice.linkAcesso = "javascript:alert(1)";
    const review = await read(); expect(review.olist.link).toBeNull(); expect(review.warnings.join(" ")).toMatch(/link do documento/);
    invoice.linkAcesso = "https://user:secret@example.test/file"; expect((await read()).olist.link).toBeNull();
  });
  it("requires explicit confirmation and forbids client-supplied invoice, tenant, status or fiscal values", () => {
    const body = { action: "apply", reviewToken: "a".repeat(64), importBilling: false, confirmed: true, note: "Nota corrigida no Olist" };
    expect(invoiceSyncActionSchema.safeParse(body).success).toBe(true);
    for (const patch of [{ confirmed: false }, { confirmed: undefined }, { importBilling: undefined }, { note: "" }, { invoiceId: "99" }, { status: 6 }, { tenantId: "other" }, { fields: { name: "injected" } }])
      expect(invoiceSyncActionSchema.safeParse({ ...body, ...patch }).success).toBe(false);
  });
});
describe("local-only invoice synchronization", () => {
  it("imports current invoice metadata without changing billing, prices, delivery, payment or ERP records", async () => {
    const before = structuredClone(order), preview = await previewOrderInvoiceSync("tenant", "order");
    const result = await applyOrderInvoiceSync("tenant", "order", "actor", { reviewToken: preview.reviewToken, importBilling: false, note: "Autorização confirmada no Olist" });
    expect(result).toMatchObject({ updated: true, emitted: false, resumed: false, importedBilling: false });
    expect(order).toEqual(before); expect(job).toMatchObject({ invoice_id: "33", invoice_status: 6, invoice_key: key, invoice_series: "2", status: "waiting", error_code: null, attempt_stage: null, authorization_requested_at: "previous", email_requested_at: "previous" });
    expect(events[0]).toMatchObject({ actor: "actor", source: "olist", note: "Autorização confirmada no Olist", importedBilling: false, changes_encrypted: expect.stringContaining("encrypted:") });
    expect(mocks.request.mock.calls.every(call => !call[2] || call[2] === "GET")).toBe(true);
    expect(mocks.query.mock.calls.some(call => /set status='pending'/.test(call[0]))).toBe(false);
  });
  it("imports only explicitly approved name and IE from the note, preserving all other billing fields", async () => {
    const before = structuredClone(order), preview = await previewOrderInvoiceSync("tenant", "order");
    await applyOrderInvoiceSync("tenant", "order", "actor", { reviewToken: preview.reviewToken, importBilling: true, note: "Importar correção da mesma nota" });
    expect(order.snapshot.billing).toEqual({ ...before.snapshot.billing, name: "Razão corrigida", stateRegistration: "110042490114" });
    expect(order.snapshot.address).toEqual(before.snapshot.address); expect(order.snapshot.items).toEqual(before.snapshot.items); expect(order.total_cents).toBe(before.total_cents);
  });
  it("keeps uncertain authorization markers for pending notes and preserves stopped jobs", async () => {
    invoice.situacao = 1; const preview = await previewOrderInvoiceSync("tenant", "order");
    await applyOrderInvoiceSync("tenant", "order", "actor", { reviewToken: preview.reviewToken, importBilling: false, note: "Conferir nota pendente" });
    expect(job).toMatchObject({ status: "blocked", invoice_status: 1, attempt_stage: "invoice_authorize", authorization_requested_at: "previous" });
    expect(events[0]).toMatchObject({ rejected_invoice_confirmed: true, invoice_id: "33", invoice_status: 1, authorization_requested_at: "previous" });
    job.status = "stopped"; invoice.situacao = 6; const stopped = await previewOrderInvoiceSync("tenant", "order");
    await applyOrderInvoiceSync("tenant", "order", "actor", { reviewToken: stopped.reviewToken, importBilling: false, note: "Consultar sem retomar" }); expect(job.status).toBe("stopped");
  });
  it("does not clear an unrelated dispatch error or uncertain dispatch operation", async () => {
    job.error_code = "olist_dispatch_review_required"; job.last_error = "Confira a expedição"; job.attempt_stage = "dispatch";
    const preview = await previewOrderInvoiceSync("tenant", "order");
    await applyOrderInvoiceSync("tenant", "order", "actor", { reviewToken: preview.reviewToken, importBilling: false, note: "Conferir apenas nota fiscal" });
    expect(job).toMatchObject({ error_code: "olist_dispatch_review_required", attempt_stage: "dispatch", last_error: "Confira a expedição", status: "review" });
  });
  it("requires another comparison if remote or local data changes and releases acquired leases", async () => {
    const preview = await previewOrderInvoiceSync("tenant", "order"); invoice.serie = "3";
    await expect(applyOrderInvoiceSync("tenant", "order", "actor", { reviewToken: preview.reviewToken, importBilling: false, note: "Consultar novamente" })).rejects.toThrow(/mudaram/);
    expect(events).toHaveLength(0); expect(mocks.query.mock.calls.at(-1)![0]).toContain("delete from commerce_olist_leases");
    invoice.serie = "2"; const fresh = await previewOrderInvoiceSync("tenant", "order"); order.snapshot.billing!.name = "Editado em outra aba";
    await expect(applyOrderInvoiceSync("tenant", "order", "actor", { reviewToken: fresh.reviewToken, importBilling: false, note: "Consultar novamente" })).rejects.toThrow(/mudaram/);
  });
});
describe("buyer invoice visibility", () => {
  it("publishes a minimal invoice DTO and never serves invalid or canceled document links", () => {
    expect(publicOrderInvoice({ ...job, invoice_status: 6, invoice_key: key, invoice_link: "https://erp.example.test/33" })).toMatchObject({ label: "Autorizada", key, link: "https://erp.example.test/33" });
    for (const status of [1, 3, 5, 10]) expect(publicOrderInvoice({ ...job, invoice_status: status, invoice_key: key, invoice_link: "https://erp.example.test/33" })).toMatchObject({ key: null, link: null });
    expect(publicOrderInvoice({ ...job, invoice_status: 6, invoice_link: "http://unsafe.test" }).link).toBeNull();
  });
  it("scopes invoice reads to the exact tenant, buyer and permitted order IDs", async () => {
    mocks.query.mockResolvedValueOnce({ rows: [{ ...job, order_id: "order" }] });
    const result = await buyerInvoicesForOrders("tenant", "buyer", ["order"]); expect(result.get("order")?.number).toBe("100");
    const [sql, args] = mocks.query.mock.calls[0]; expect(args).toEqual(["tenant", "buyer", ["order"]]); expect(sql).toContain("o.customer_id=$2"); expect(sql).toContain("o.payment_environment='production'"); expect(sql).toContain("o.deleted_at is null");
  });
});
