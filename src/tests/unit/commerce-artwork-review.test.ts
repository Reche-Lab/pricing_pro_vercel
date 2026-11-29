// @vitest-environment node
import { describe, expect, it } from "vitest";
import { artworkReviewBatch, artworkReviewRequestSchema, type ReviewProof } from "@/services/commerce/order-artwork-review";
import { geometryHash, type CommerceOrder, type CommerceProduct } from "@/repositories/commerce";

const product = { id: "product", personalized: true, geometry: { shape: "circle", widthMm: 35, heightMm: 35, cornerStyle: "sharp", cornerRadiusMm: 0, rotationDegrees: 0, allowPrintRotation: true }, margins: { bleedMm: 2, safeMarginMm: 2 } } as CommerceProduct;
const lineId = "10000000-0000-4000-8000-000000000001";
const order = { snapshot: { lines: [{ id: lineId, productId: product.id, artworkId: "art" }], products: [product] } } as CommerceOrder;
const proof: ReviewProof = { line_id: lineId, side: "front", revision: 2, prepared_path: "private/prepared.png", reviewed_at: new Date(), published_at: null, approved_at: null, crop: { geometryHash: geometryHash(product) } };
describe("versioned artwork review batches", () => {
  it("requires every personalized face to be prepared and internally reviewed", () => {
    expect(artworkReviewBatch(order, []).ready).toBe(false);
    expect(artworkReviewBatch(order, [{ ...proof, reviewed_at: null }]).ready).toBe(false);
    expect(artworkReviewBatch(order, [{ ...proof, prepared_path: null }]).ready).toBe(false);
    expect(artworkReviewBatch(order, [{ ...proof, crop: { geometryHash: "stale" } }]).ready).toBe(false);
    expect(artworkReviewBatch(order, [proof])).toMatchObject({ total: 1, reviewed: 1, approved: 0, ready: true });
  });
  it("includes both sides even when the same source artwork is repeated", () => {
    const double = { ...order, snapshot: { ...order.snapshot, products: [{ ...product, artworkOptions: { doubleSided: true } }] } } as CommerceOrder;
    expect(artworkReviewBatch(double, [proof])).toMatchObject({ total: 2, reviewed: 1, ready: false });
    const rows = [proof, { ...proof, side: "back" as const }];
    const batch = artworkReviewBatch(double, rows);
    expect(batch).toMatchObject({ total: 2, reviewed: 2, ready: true });
    expect(batch.manifest.map(entry => entry.side)).toEqual(["back", "front"]);
    expect(artworkReviewBatch(double, [...rows].reverse()).key).toBe(batch.key);
    expect(artworkReviewBatch(double, [proof, { ...rows[1], revision: 3 }]).key).not.toBe(batch.key);
  });
  it("preserves existing customer approvals without requesting approval again for a finished set", () => {
    expect(artworkReviewBatch(order, [{ ...proof, reviewed_at: null, approved_at: new Date() }])).toMatchObject({ reviewed: 1, approved: 1, ready: false });
    const plain = { ...order, snapshot: { ...order.snapshot, products: [{ ...product, personalized: false }] } };
    expect(artworkReviewBatch(plain, [])).toMatchObject({ total: 0, ready: false });
  });
  it("rejects empty requests, extra fields, invalid sides or unversioned proofs", () => {
    const request = { action: "request_review", proofs: [{ lineId, side: "front", revision: 2 }] };
    expect(artworkReviewRequestSchema.safeParse(request).success).toBe(true);
    expect(artworkReviewRequestSchema.safeParse({ ...request, proofs: [] }).success).toBe(false);
    expect(artworkReviewRequestSchema.safeParse({ ...request, to: "someone@example.test" }).success).toBe(false);
    expect(artworkReviewRequestSchema.safeParse({ ...request, proofs: [{ lineId, side: "other", revision: 2 }] }).success).toBe(false);
    expect(artworkReviewRequestSchema.safeParse({ ...request, proofs: [{ lineId, side: "front" }] }).success).toBe(false);
  });
  it("trims optional customer messages and limits their length", () => {
    const request = { action: "request_review", proofs: [{ lineId, side: "front", revision: 2 }] };
    expect(artworkReviewRequestSchema.parse({ ...request, editorMessage: "  Confira as duas faces.  " }).editorMessage).toBe("Confira as duas faces.");
    expect(artworkReviewRequestSchema.safeParse({ ...request, editorMessage: "x".repeat(1501) }).success).toBe(false);
    expect(artworkReviewRequestSchema.safeParse({ ...request, editorMessage: { note: "Inválido" } }).success).toBe(false);
  });
});
