import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newNfcDocument, nfcChoiceSchema, nfcCustomerAllowed, nfcDocumentSchema, nfcHttpsUrl, nfcProjectIsLive, nfcProjectMutation, publicNfcSettings, publishedNfcDocument } from "@/domain/commerce/nfc";
import { cartLineSchema, storeSettingsSchema } from "@/domain/commerce/schemas";
import { nfcVcard } from "@/services/commerce/nfc-vcard";
import { nfcOrderFingerprint } from "@/services/commerce/nfc-order";
import { NfcPageView } from "@/components/commerce/NfcPageView";
import { discoverySettings } from "../fixtures/commerce-discovery";

describe("NFC documents and safe public destinations", () => {
  it("normalizes the beta allowlist, hides private emails and does not trust an unauthenticated email", () => {
    const settings = storeSettingsSchema.parse({ ...discoverySettings, nfcEnabled: true, nfcTestMode: true, nfcTestEmails: [" BETA@example.com ", "beta@example.com"] });
    expect(settings.nfcTestEmails).toEqual(["beta@example.com"]);
    expect(nfcCustomerAllowed(settings, "BETA@example.com")).toBe(true);
    expect(nfcCustomerAllowed(settings, "another@example.com")).toBe(false); expect(nfcCustomerAllowed(settings)).toBe(false);
    const publicSettings = publicNfcSettings(settings);
    expect(publicSettings.nfcEnabled).toBe(false); expect(JSON.stringify(publicSettings)).not.toContain("beta@example.com");
    expect("nfcTestEmails" in publicSettings).toBe(false);
    expect(nfcCustomerAllowed({ ...settings, nfcTestMode: false })).toBe(true);
  });
  it("does not treat a prepared, expired or suspended page as a publicly active QR destination", () => {
    for (const status of ["pending_purchase", "test_expired", "suspended"] as const) expect(nfcProjectIsLive({ published: newNfcDocument("card"), activation: { status, testExpiresAt: null } })).toBe(false);
    expect(nfcProjectIsLive({ published: newNfcDocument("card"), activation: { status: "active", testExpiresAt: null } })).toBe(true);
  });
  it.each(["http://example.com", "javascript:alert(1)", "data:text/html,test", "https://user:secret@example.com", "https://127.0.0.1", "https://localhost", "https://host.internal", "https://example.com:8443", "https://example.com/\nattack"])("rejects unsafe destination %s", url => {
    expect(nfcHttpsUrl.safeParse(url).success).toBe(false);
  });
  it.each(["https://wa.me/5511999999999", "https://www.instagram.com/ground_shop/", "https://example.com/path?q=convite#mensagem"])("accepts public HTTPS destination %s", url => {
    expect(nfcHttpsUrl.parse(url)).toBe(url);
  });
  it("keeps the feature off by default and discards a recording destination when switching home", () => {
    expect(storeSettingsSchema.parse(discoverySettings).nfcEnabled).toBeUndefined();
    expect(nfcChoiceSchema.parse({ mode: "home", url: "https://example.com", projectId: crypto.randomUUID(), source: "page" })).toEqual({ mode: "home" });
    expect(nfcChoiceSchema.safeParse({ mode: "team", source: "external" }).success).toBe(false);
    expect(nfcProjectMutation.safeParse({ action: "publish", version: 1 }).success).toBe(false);
    expect(nfcProjectMutation.safeParse({ action: "publish", version: 1, confirmed: true, tenantId: "forged" }).success).toBe(false);
  });
  it("publishes only fields belonging to the selected template and validates contacts and duplicate buttons", () => {
    const draft = { ...newNfcDocument("links"), company: "Private company", email: "private@example.com", message: "Private message" };
    expect(publishedNfcDocument(draft)).toMatchObject({ company: "", email: "", message: "" });
    expect(nfcDocumentSchema.safeParse({ ...draft, phone: "+55 text" }).success).toBe(false);
    const link = { id: crypto.randomUUID(), label: "Site", url: "https://example.com" };
    expect(nfcDocumentSchema.safeParse({ ...draft, links: [link, link] }).success).toBe(false);
  });
  it("escapes user content instead of interpreting scripts and uses nofollow on public buttons", () => {
    const page = { ...newNfcDocument("message"), title: "<script>alert(1)</script>", message: "<img src=x onerror=alert(1)>", links: [{ id: crypto.randomUUID(), label: "<b>Site</b>", url: "https://example.com" }] };
    const html = renderToStaticMarkup(<NfcPageView document={page}/>);
    expect(html).toContain("&lt;script&gt;"); expect(html).not.toContain("<script");
    expect(html).toContain("ugc nofollow noopener noreferrer");
  });
  it("generates a UTF-8 vCard with CRLF, escaping and valid folded lines", () => {
    const card = { ...newNfcDocument("card"), title: "José, Cliente; ".repeat(6), company: "A;B, C\\D", email: "public@example.com", phone: "+5511999999999" };
    const text = nfcVcard(card), unfolded = text.replace(/\r\n /g, "");
    expect(text.startsWith("BEGIN:VCARD\r\nVERSION:3.0\r\n")).toBe(true);
    expect(unfolded).toContain("ORG:A\\;B\\, C\\\\D");
    expect(unfolded).toContain("EMAIL;TYPE=INTERNET:public@example.com");
    expect(text.endsWith("END:VCARD\r\n")).toBe(true);
    for (const line of text.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
    expect(text).not.toContain("�");
  });
  it("keeps one URL per independent line and fingerprints the exact recording instructions", () => {
    const first = cartLineSchema.parse({ id: crypto.randomUUID(), productId: crypto.randomUUID(), quantity: 3, artworkName: "", artworkId: null, nfc: { mode: "team", source: "external", url: "https://example.com/one" } });
    const second = { ...first, id: crypto.randomUUID(), nfc: { mode: "team", source: "external", url: "https://example.com/two" } as const };
    expect(nfcOrderFingerprint([first, second])).not.toBe(nfcOrderFingerprint([first]));
    expect(nfcOrderFingerprint([first])).not.toBe(nfcOrderFingerprint([{ ...first, quantity: 4 }]));
  });
});
