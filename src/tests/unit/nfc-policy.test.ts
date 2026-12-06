import { describe, expect, it } from "vitest";
import { addHostingMonths, DEFAULT_NFC_POLICY, nfcPolicySchema, nfcTerms } from "@/domain/commerce/nfc-policy";
describe("NFC commercial policy", () => {
  it("defaults to 90-day inactivity, 30-day recovery and 24-month hosting", () => {
    expect(DEFAULT_NFC_POLICY).toMatchObject({ inactiveDays: 90, recoveryDays: 30, hostingMonths: 24, testDays: 7, freeProjects: 3 });
    expect(DEFAULT_NFC_POLICY.draftWarnings).toEqual([30, 7]); expect(DEFAULT_NFC_POLICY.hostingWarnings).toEqual([60, 30, 7]);
  });
  it("rejects unsafe limits and warnings after the deadline", () => {
    for (const patch of [{ hostingMonths: 0 }, { inactiveDays: 7 }, { freeProjects: 21 }, { accountPages: 2 }, { tenantPages: 1 }, { draftWarnings: [7, 7] }, { closureNoticeDays: 0 }]) expect(nfcPolicySchema.safeParse(patch).success).toBe(false);
    expect(nfcPolicySchema.safeParse({ inactiveDays: 180, recoveryDays: 60, hostingMonths: 36 }).success).toBe(true);
  });
  it("does not roll January 31 into March when adding a month", () => {
    expect(addHostingMonths(new Date("2026-01-31T12:00:00Z"), 1).toISOString()).toBe("2026-02-28T12:00:00.000Z");
  });
  it("states duration, renewal, external services and no lifetime promise", () => {
    const text = nfcTerms(DEFAULT_NFC_POLICY); expect(text).toContain("24 meses"); expect(text).toContain("90 dias"); expect(text).toContain("Não há promessa de hospedagem vitalícia");
    expect(nfcTerms({ ...DEFAULT_NFC_POLICY, renewal: "free" })).toContain("sem custo adicional");
  });
});
