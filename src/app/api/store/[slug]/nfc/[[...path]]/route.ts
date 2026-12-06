import { z } from "zod";
import QRCode from "qrcode";
import { getCommerceStore } from "@/repositories/commerce";
import { assertNfcCustomer, assertNfcEnabled, createNfcProject, listNfcProjects, mutateNfcProject, publicNfcProject, readNfcImage, saveNfcImage } from "@/repositories/commerce-nfc";
import { CommerceError } from "@/domain/commerce/commerce";
import { nfcHttpsUrl, nfcProjectIsLive, nfcProjectMutation } from "@/domain/commerce/nfc";
import { commerceStoreUrl } from "@/domain/commerce/domains";
import { buyerContext, checkCommerceOrigin, commerceFailure, commerceJson, readCommerceBody } from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
import { commerceMediaSchema, normalizeCommerceImage } from "@/services/commerce/media";
import { nfcVcard } from "@/services/commerce/nfc-vcard";
import { getNfcContract } from "@/repositories/nfc-contracts";
export const maxDuration = 30;
type Props = { params: Promise<{ slug: string; path?: string[] }> };
const uuid = z.string().uuid();
const createSchema = z.object({ template: z.enum(["card", "links", "message"]) }).strict();
const imageSchema = commerceMediaSchema.omit({ purpose: true }).extend({ version: z.number().int().positive() }).strict();
function binary(bytes: Uint8Array | string, type: string, filename?: string) {
  return new Response(typeof bytes === "string" ? bytes : new Uint8Array(bytes), { headers: { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-robots-tag": "noindex, nofollow", ...(filename ? { "content-disposition": `attachment; filename="${filename}"` } : {}) } });
}
export async function GET(request: Request, { params }: Props) {
  try {
    const { slug, path = [] } = await params, store = await getCommerceStore(slug);
    if (!store) throw new CommerceError("Loja indisponível.", 404);
    const blocked = await enforcePublicRateLimit(request, `nfc:${slug}`, { action: "nfc.read", limit: 120, windowSeconds: 60 });
    if (blocked) return blocked;
    if (path.length === 1 && path[0] === "guide-qr") {
      assertNfcEnabled(store);
      if (store.settings.nfcTestMode) { const { session } = await buyerContext(slug); await assertNfcCustomer(store, session); }
      const url = nfcHttpsUrl.parse(`${commerceStoreUrl(slug)}/nfc#guia`);
      return binary(await QRCode.toBuffer(url, { width: 768, margin: 4, errorCorrectionLevel: "M" }), "image/png", "guia-nfc.png");
    }
    if (path.length === 3 && path[0] === "public") {
      const project = await publicNfcProject(store, path[1]);
      if (!project) throw new CommerceError("Página indisponível.", 404);
      if (path[2] === "image") {
        const bytes = await readNfcImage(store, { code: path[1] });
        if (!bytes) throw new CommerceError("Imagem indisponível.", 404);
        return binary(bytes, "image/webp");
      }
      if (path[2] === "contact" && project.document.template === "card") return binary(nfcVcard(project.document), "text/vcard; charset=utf-8", "contato.vcf");
    }
    assertNfcEnabled(store);
    const { session } = await buyerContext(slug);
    if (!session.customer_id) throw new CommerceError("Entre na sua conta para acessar Meu NFC.", 401);
    await assertNfcCustomer(store, session);
    if (!path.length) return commerceJson({ projects: await listNfcProjects(store, session), testMode: Boolean(store.settings.nfcTestMode), policy: (await getNfcContract(store.tenant_id)).policy });
    if (path.length === 2 && uuid.safeParse(path[0]).success && path[1] === "export") {
      const project = (await listNfcProjects(store, session)).find(p => p.id === path[0]);
      if (!project) throw new CommerceError("Projeto não encontrado.", 404);
      const images: Record<string, string> = {};
      for (const imageId of new Set([project.draft.imageId, project.published?.imageId].filter((id): id is string => Boolean(id)))) {
        const bytes = await readNfcImage(store, { id: imageId, session }); if (bytes) images[imageId] = `data:image/webp;base64,${bytes.toString("base64")}`;
      }
      return binary(JSON.stringify({ title: project.draft.title, draft: project.draft, published: project.published, images, publicUrl: project.url, hostingExpiresAt: project.activation?.hostingExpiresAt }, null, 2), "application/json; charset=utf-8", "meu-nfc.json");
    }
    if (path.length === 2 && path[0] === "images" && uuid.safeParse(path[1]).success) {
      const bytes = await readNfcImage(store, { id: path[1], session });
      if (!bytes) throw new CommerceError("Imagem indisponível.", 404);
      return binary(bytes, "image/webp");
    }
    if (path.length === 2 && uuid.safeParse(path[0]).success && path[1] === "qr") {
      const project = (await listNfcProjects(store, session)).find(project => project.id === path[0]);
      if (!project) throw new CommerceError("Página não encontrada nesta conta.", 404);
      const preview = new URL(request.url).searchParams.get("preview") === "1";
      if (!preview && !nfcProjectIsLive(project)) throw new CommerceError("O QR definitivo será liberado após uma compra NFC com pagamento confirmado. Você pode baixar o QR da prévia privada.", 409);
      const url = preview ? `${commerceStoreUrl(slug)}/nfc/meus?projeto=${project.id}` : project.url;
      return binary(await QRCode.toBuffer(url, { width: 1024, margin: 4, errorCorrectionLevel: "M" }), "image/png", preview ? "nfc-previa-privada.png" : "meu-nfc.png");
    }
    throw new CommerceError("Recurso não encontrado.", 404);
  } catch (error) { return commerceFailure(error, "nfc.read"); }
}
export async function POST(request: Request, { params }: Props) {
  try {
    checkCommerceOrigin(request);
    const { slug, path = [] } = await params, { store, session } = await buyerContext(slug);
    assertNfcEnabled(store);
    if (!session.customer_id) throw new CommerceError("Entre na sua conta para criar uma página.", 401);
    await assertNfcCustomer(store, session);
    const blocked = await enforcePublicRateLimit(request, `nfc:${slug}:${session.customer_id}`, { action: "nfc.create_or_upload", limit: 20, windowSeconds: 3600 });
    if (blocked) return blocked;
    if (!path.length) { const input = await readCommerceBody(request, createSchema, 2048); return commerceJson({ project: await createNfcProject(store, session, input.template) }, 201); }
    if (path.length === 2 && uuid.safeParse(path[0]).success && path[1] === "image") {
      const input = await readCommerceBody(request, imageSchema, 4300000);
      const bytes = await normalizeCommerceImage({ ...input, purpose: "logo" });
      return commerceJson({ project: await saveNfcImage(store, session, path[0], input.version, bytes) });
    }
    throw new CommerceError("Recurso não encontrado.", 404);
  } catch (error) { return commerceFailure(error, "nfc.create_or_upload"); }
}
export async function PUT(request: Request, { params }: Props) {
  try {
    checkCommerceOrigin(request);
    const { slug, path = [] } = await params, { store, session } = await buyerContext(slug);
    assertNfcEnabled(store);
    if (!session.customer_id) throw new CommerceError("Entre na sua conta para editar a página.", 401);
    await assertNfcCustomer(store, session);
    if (path.length !== 1 || !uuid.safeParse(path[0]).success) throw new CommerceError("Página não encontrada.", 404);
    const blocked = await enforcePublicRateLimit(request, `nfc:${slug}:${session.customer_id}`, { action: "nfc.update", limit: 60, windowSeconds: 60 });
    if (blocked) return blocked;
    const input = await readCommerceBody(request, nfcProjectMutation, 64000);
    return commerceJson({ project: await mutateNfcProject(store, session, path[0], input) });
  } catch (error) { return commerceFailure(error, "nfc.update"); }
}
