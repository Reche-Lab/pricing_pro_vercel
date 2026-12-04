import type { DashboardOverview } from "@/repositories/dashboard";
import type { DashboardStore } from "@/repositories/dashboard-commerce";

export const dashboardStore: DashboardStore = { name: "Ground Shop", slug: "ground-shop", status: "published" };
export const dashboardFixture: DashboardOverview = {
  metrics: { quotes_month: 42, quoted_total_month: "18750.40", avg_ticket_month: "446.44", accepted_month: 18, rejected_month: 4, pending_month: 20, avg_margin_recent: "36.20", low_margin_count: 2 },
  recentQuotes: [
    { id: "00000000-0000-4000-8000-000000000001", customer_name: "Empresa de eventos", status: "sent", grand_total: "1250.50", margin_percent: "32", created_at: "2026-12-03T12:00:00Z" },
    { id: "00000000-0000-4000-8000-000000000002", customer_name: "Equipe de comunicação", status: "accepted", grand_total: "890.00", margin_percent: "35", created_at: "2026-12-02T12:00:00Z" },
  ],
  topProducts: [{ variant_id: "variant", product_label: "Botton personalizado · 3,5 cm", quote_count: 24, total_quantity: 2100, total_value: "9200", avg_margin: "36" }],
  setup: { variants_count: 8, variants_without_curve: 1, platforms_count: 3, platforms_without_fee: 0, packaging_count: 4, customers_count: 132, active_members: 3, invited_members: 0, shipments_pending: 5 },
  tenantProfile: { name: "Ground Shop", logo_url: null, company_phone: "11999990000", company_site: "https://example.test", company_document: "00000000000000", postal_code: "01001000", address_line: "Rua de teste", city: "São Paulo", state: "SP" },
  integrations: [{ provider: "melhor_envio", status: "active" }, { provider: "olist", status: "active" }],
};
