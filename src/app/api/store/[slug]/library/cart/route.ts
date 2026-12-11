import { libraryKitSchema } from "@/domain/commerce/library-cart";
import { CommerceError } from "@/domain/commerce/commerce";
import { addLibraryKit } from "@/services/commerce/library-cart";
import {
  buyerContext,
  checkCommerceOrigin,
  commerceFailure,
  commerceJson,
  readCommerceBody,
} from "@/services/commerce/http";
import { enforcePublicRateLimit } from "@/lib/security/public-rate-limit";
export const maxDuration = 60;
export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    checkCommerceOrigin(request);
    const input = await readCommerceBody(request, libraryKitSchema, 8192);
    const { store, session } = await buyerContext((await params).slug, true);
    if (!store.art_library_enabled)
      throw new CommerceError("Biblioteca indisponível.", 404);
    const blocked = await enforcePublicRateLimit(
      request,
      `${store.tenant_id}:${session.id}`,
      { action: "library.cart", limit: 20, windowSeconds: 600 },
    );
    if (blocked) return blocked;
    return commerceJson({
      ok: true,
      ...(await addLibraryKit(store, session, input)),
    });
  } catch (error) {
    return commerceFailure(error, "library.cart.add");
  }
}
