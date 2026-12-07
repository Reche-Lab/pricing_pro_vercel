// @vitest-environment node
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/schedules/commerce-traffic-cleanup/route";
import { purgeExpiredCommerceTraffic } from "@/repositories/commerce-traffic";
vi.mock("@/repositories/commerce-traffic", () => ({ purgeExpiredCommerceTraffic: vi.fn() }));
function dispatch(name = "commerce-traffic-cleanup") {
  return new Request("http://localhost/api/schedules/commerce-traffic-cleanup", { method: "POST", headers: {
    "ce-specversion": "1.0", "ce-type": "com.vercel.schedule.v1beta", "ce-source": "vercel/schedules", "ce-id": "traffic-execution-test",
    "ce-vssscheduleid": "traffic-test", "ce-vssschedulename": name, "ce-vssnamespace": "default", "ce-vssscheduledat": "2026-12-07T06:20:00Z",
    "ce-vssschedulesource": "static", "ce-vssexpression": "20 3 * * *",
  } });
}
beforeEach(() => { vi.stubEnv("VERCEL_ENV","production"); vi.stubEnv("COMMERCE_ENABLED","true"); vi.mocked(purgeExpiredCommerceTraffic).mockResolvedValue(0); });
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
describe("private traffic retention schedule", () => {
  it("rejects ordinary public calls and another schedule's dispatch", async () => {
    expect((await POST(new Request("http://localhost/", { method: "POST" }))).status).toBe(400);
    await expect(POST(dispatch("other"))).rejects.toThrow("Unexpected traffic"); expect(purgeExpiredCommerceTraffic).not.toHaveBeenCalled();
  });
  it.each(["preview","development"])("does not delete data in %s", async environment => {
    vi.stubEnv("VERCEL_ENV",environment); expect((await POST(dispatch())).status).toBe(200); expect(purgeExpiredCommerceTraffic).not.toHaveBeenCalled();
  });
  it("keeps retention running when commerce collection has been disabled", async () => {
    vi.stubEnv("COMMERCE_ENABLED","false"); expect((await POST(dispatch())).status).toBe(200); expect(purgeExpiredCommerceTraffic).toHaveBeenCalledOnce();
  });
  it("stops after a small batch and caps large backlogs", async () => {
    vi.mocked(purgeExpiredCommerceTraffic).mockResolvedValueOnce(5000).mockResolvedValueOnce(5);
    expect((await POST(dispatch())).status).toBe(200); expect(purgeExpiredCommerceTraffic).toHaveBeenCalledTimes(2);
    vi.mocked(purgeExpiredCommerceTraffic).mockClear().mockResolvedValue(5000); await POST(dispatch()); expect(purgeExpiredCommerceTraffic).toHaveBeenCalledTimes(10);
  });
  it("declares a private daily target with Brasília timezone", () => {
    const config = JSON.parse(readFileSync("vercel.json","utf8"));
    expect(config.schedules["commerce-traffic-cleanup"]).toEqual({ schedule: "20 3 * * *", timezone: "America/Sao_Paulo", jitter: 15, function: "api/schedules/commerce-traffic-cleanup" });
    expect(config.functions["src/app/api/schedules/commerce-traffic-cleanup/route.ts"].experimentalTriggers).toEqual([{ type: "schedule/v1beta" }]);
  });
});
