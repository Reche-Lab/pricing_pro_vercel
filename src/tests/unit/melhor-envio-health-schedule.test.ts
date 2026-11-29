// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/schedules/melhor-envio-health/route";
import { getPool } from "@/lib/db/client";
import { claimHealthLease, releaseHealthLease } from "@/repositories/melhor-envio-health";
import { checkCarrierHealth } from "@/services/melhor-envio/managed-connection";
import { processCarrierHealthEmails } from "@/services/melhor-envio/health-emails";
vi.mock("@/lib/db/client", () => ({ getPool: vi.fn() }));
vi.mock("@/repositories/melhor-envio-health", () => ({ claimHealthLease: vi.fn(), releaseHealthLease: vi.fn() }));
vi.mock("@/services/melhor-envio/managed-connection", () => ({ checkCarrierHealth: vi.fn() }));
vi.mock("@/services/melhor-envio/health-emails", () => ({ processCarrierHealthEmails: vi.fn() }));
const query = vi.fn();
const dispatch = () => new Request("http://localhost/api/schedules/melhor-envio-health", { method: "POST", headers: {
  "ce-specversion": "1.0", "ce-type": "com.vercel.schedule.v1beta", "ce-source": "vercel/schedules", "ce-id": "test-run", "ce-vssscheduleid": "test-schedule", "ce-vssschedulename": "melhor-envio-health", "ce-vssnamespace": "default", "ce-vssscheduledat": new Date().toISOString(), "ce-vssschedulesource": "static", "ce-vssexpression": "*/15 * * * *",
} });
beforeEach(() => {
  vi.clearAllMocks(); vi.stubEnv("VERCEL_ENV", "production"); query.mockResolvedValue({ rows: [{ tenant_id: "tenant-a" }] }); vi.mocked(getPool).mockReturnValue({ query } as never); vi.mocked(claimHealthLease).mockResolvedValue(true);
});
afterEach(() => vi.unstubAllEnvs());
describe("private integration health schedule", () => {
  it("rejects a regular HTTP request", async () => { expect((await POST(new Request("http://localhost", { method: "POST" }))).status).toBe(400); expect(checkCarrierHealth).not.toHaveBeenCalled(); });
  it.each(["preview", "development"])("does not touch credentials in %s", async env => { vi.stubEnv("VERCEL_ENV", env); await POST(dispatch()); expect(getPool).not.toHaveBeenCalled(); });
  it("checks due active tenants and sends a bounded number of queued alerts", async () => {
    expect((await POST(dispatch())).status).toBe(200); expect(checkCarrierHealth).toHaveBeenCalledWith("tenant-a"); expect(processCarrierHealthEmails).toHaveBeenCalledWith(1);
    expect(query.mock.calls[0][0]).toContain("i.status<>'disabled'"); expect(query.mock.calls[0][0]).toContain("h.next_check_at<=now()");
  });
  it("deduplicates schedule deliveries", async () => { vi.mocked(claimHealthLease).mockResolvedValueOnce(false); await POST(dispatch()); expect(checkCarrierHealth).not.toHaveBeenCalled(); });
  it("releases a failed execution for a later retry", async () => {
    vi.mocked(checkCarrierHealth).mockRejectedValueOnce(new Error("database down")); await expect(POST(dispatch())).rejects.toThrow("database down"); expect(releaseHealthLease).toHaveBeenCalled();
  });
  it("declares a private, plan-compatible target with no public path", () => {
    const config = JSON.parse(readFileSync("vercel.json", "utf8")); expect(config.schedules["melhor-envio-health"]).toEqual({ schedule: "*/15 * * * *", timezone: "America/Sao_Paulo", jitter: 15, function: "api/schedules/melhor-envio-health" });
    expect(config.functions["src/app/api/schedules/melhor-envio-health/route.ts"].experimentalTriggers).toEqual([{ type: "schedule/v1beta" }]); expect(config.schedules["melhor-envio-health"]).not.toHaveProperty("path");
  });
});
