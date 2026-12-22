import { z } from "zod";
import { lineArtworkFaces, artworkSideLabel } from "./artwork-faces";
import { defaultArtworkOptions } from "./artwork-options";

const snapshotSchema = z.object({
  lines: z.array(z.object({ id: z.string(), productId: z.string(), quantity: z.number().int().positive(), artworkId: z.string().nullable().optional(), backArtworkId: z.string().nullable().optional(), preparation: z.enum(["customer", "team"]).optional() })).min(1).max(40),
  products: z.array(z.object({ id: z.string(), name: z.string().max(300), personalized: z.boolean(), artworkOptions: z.object({ doubleSided: z.boolean().optional() }).optional() })).max(40),
});
const proofsSchema = z.array(z.object({ lineId: z.string(), side: z.enum(["front", "back"]), prepared: z.boolean(), approved: z.boolean(), authorized: z.boolean() })).max(80);

export function saleArtworkOverview(snapshot: unknown, rawProofs: unknown): { summary: string; lines: string[] } {
  const parsed = snapshotSchema.safeParse(snapshot), proofs = proofsSchema.safeParse(rawProofs);
  const unknown = { summary: "Situação das artes a conferir no pedido", lines: ["Confira a preparação e a aprovação das artes no painel antes de produzir."] };
  if (!parsed.success || parsed.data.lines.some(line => !parsed.data.products.some(product => product.id === line.productId))) return unknown;
  const counts = { approved: 0, authorized: 0, waiting: 0, team: 0 };
  const lines: string[] = [];
  for (const line of parsed.data.lines) {
    const product = parsed.data.products.find(product => product.id === line.productId)!;
    if (!product.personalized) continue;
    if (!proofs.success) return unknown;
    const faces = lineArtworkFaces({ artworkId: line.artworkId ?? null, backArtworkId: line.backArtworkId }, { artworkOptions: { ...defaultArtworkOptions(), ...product.artworkOptions } });
    const statuses = faces.map(face => {
      const proof = proofs.data.find(proof => proof.lineId === line.id && proof.side === face.side);
      let status: string;
      if (!proof?.prepared) { counts.team++; status = line.preparation === "team" ? "Ajuste solicitado à equipe" : "Preparação/revisão pela equipe"; }
      else if (proof.approved) { counts.approved++; status = "Aprovada pelo cliente"; }
      else if (proof.authorized) { counts.authorized++; status = "Liberada internamente, sem aprovação do cliente"; }
      else { counts.waiting++; status = "Aguardando aprovação do cliente"; }
      return `${artworkSideLabel(face.side)}: ${status}`;
    });
    lines.push(`${product.name} · ${line.quantity.toLocaleString("pt-BR")} un. · ${statuses.join(" | ")}`);
  }
  if (!lines.length) return { summary: "Produtos sem personalização de arte", lines: ["Este pedido não exige preparação de artes."] };
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const summary = counts.approved === total ? "Todas as artes já foram aprovadas pelo cliente" : [
    counts.team ? `${counts.team} face(s) precisam de preparo/ajuste pela equipe` : "",
    counts.waiting ? `${counts.waiting} face(s) aguardam aprovação do cliente` : "",
    counts.approved ? `${counts.approved} face(s) aprovadas pelo cliente` : "",
    counts.authorized ? `${counts.authorized} face(s) liberadas internamente` : "",
  ].filter(Boolean).join(" · ");
  return { summary, lines };
}
