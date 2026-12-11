import { createHash, randomUUID } from "node:crypto";
import { getPool } from "@/lib/db/client";
import { CommerceError, calculateCart } from "@/domain/commerce/commerce";
import {
  appendLibraryKit,
  libraryKitFingerprint,
  libraryKitLine,
  type LibraryKitInput,
  type LibraryKitResult,
} from "@/domain/commerce/library-cart";
import { cartSchema, type CartLine } from "@/domain/commerce/schemas";
import {
  commerceProducts,
  geometryHash,
  replaceCart,
  type BuyerSession,
  type CommerceStore,
} from "@/repositories/commerce";
import { librarySource, lockLibrary } from "@/repositories/commerce-library";
import {
  uploadArtworkObject,
  deleteArtworkObject,
} from "@/services/storage/artwork-storage";
import { librarySelectionSource } from "./library";
import { sameLibraryFrame } from "@/domain/commerce/library-framing";
import type { LibraryCrop } from "@/domain/commerce/library";

export async function addLibraryKit(
  store: CommerceStore,
  session: BuyerSession,
  input: LibraryKitInput,
): Promise<LibraryKitResult> {
  const requestHash = createHash("sha256")
    .update(libraryKitFingerprint(input))
    .digest("hex");
  const client = await getPool().connect();
  const staged: Array<{ productId: string; path: string }> = [],
    used = new Set<string>();
  let transaction = false,
    commitAttempted = false,
    committed = false;
  async function previous() {
    const row = (
      await client.query<{ request_hash: string; result: LibraryKitResult }>(
        "select request_hash,result from commerce_library_cart_requests where tenant_id=$1 and session_id=$2 and request_id=$3",
        [store.tenant_id, session.id, input.requestId],
      )
    ).rows[0];
    if (!row) return null;
    if (row.request_hash !== requestHash)
      throw new CommerceError(
        "Esta tentativa já foi utilizada com outros itens. Confira a seleção antes de continuar.",
        409,
      );
    return { ...row.result, alreadyAdded: true };
  }
  try {
    const receipt = await previous();
    if (receipt) return receipt;
    if (session.revision !== input.revision)
      throw new CommerceError(
        "O carrinho mudou. Confira a seleção e tente novamente.",
        409,
        { code: "cart_changed" },
      );
    const products = await commerceProducts(store.tenant_id, client);
    const selected = input.items.map((item) => {
      const product = products.find(
        (p) => p.id === item.productId && p.personalized && p.geometry,
      );
      if (!product)
        throw new CommerceError(
          "Um produto não está mais disponível para esta arte.",
          409,
        );
      libraryKitLine(product, item.quantity, "", randomUUID(), null);
      return product;
    });
    const source = await librarySelectionSource(
      store.tenant_id,
      input.artworkId,
      selected[0].id,
      false,
    );
    if (source.art.version !== input.artworkVersion)
      throw new CommerceError(
        "Esta arte foi atualizada. Reabra a galeria antes de continuar.",
        409,
      );
    const compatible = (
      await client.query<{ product_id: string }>(
        "select product_id from commerce_library_products where tenant_id=$1 and artwork_id=$2 and product_id=any($3::uuid[])",
        [store.tenant_id, input.artworkId, selected.map((p) => p.id)],
      )
    ).rows;
    if (compatible.length !== selected.length)
      throw new CommerceError(
        "Um produto não é compatível com esta arte.",
        409,
      );
    for (const product of selected) {
      const path = `${store.tenant_id}/commerce/${session.id}/${randomUUID()}.webp`;
      staged.push({ productId: product.id, path });
      if (
        !(await uploadArtworkObject({
          path,
          bytes: source.file.bytes,
          contentType: "image/webp",
        }))
      )
        throw new CommerceError("Armazenamento de artes indisponível.", 503);
    }
    await client.query("begin");
    transaction = true;
    await lockLibrary(client, store.tenant_id);
    const current = (
      await client.query<BuyerSession>(
        "select * from commerce_sessions where tenant_id=$1 and id=$2 and expires_at>now() for update",
        [store.tenant_id, session.id],
      )
    ).rows[0];
    if (!current)
      throw new CommerceError("Sua sessão expirou. Reabra a loja.", 401);
    const repeated = await previous();
    if (repeated) {
      await client.query("rollback");
      transaction = false;
      return repeated;
    }
    if (current.revision !== input.revision)
      throw new CommerceError(
        "O carrinho mudou em outra aba. Confira antes de adicionar o kit.",
        409,
        { code: "cart_changed" },
      );
    const art = await librarySource(
      store.tenant_id,
      input.artworkId,
      "public",
      client,
    );
    if (art.version !== input.artworkVersion)
      throw new CommerceError(
        "Esta arte foi atualizada. Reabra a galeria antes de continuar.",
        409,
      );
    const freshProducts = await commerceProducts(store.tenant_id, client);
    const originals = (
      await client.query<{
        id: string;
        product_id: string;
        initial_crop: (LibraryCrop & { geometryHash?: string }) | null;
      }>(
        `select id,product_id,initial_crop from commerce_artworks where tenant_id=$1 and session_id=$2 and library_artwork_id=$3 and library_version=$4
      and content_hash=$5 and crop is null and prepared_path is null and approved_at is null`,
        [store.tenant_id, session.id, art.id, art.version, art.content_hash],
      )
    ).rows;
    const additions: CartLine[] = [];
    for (const item of input.items) {
      const product = freshProducts.find(
        (p) => p.id === item.productId && p.personalized && p.geometry,
      );
      const binding = (
        await client.query(
          "select initial_crop from commerce_library_products where tenant_id=$1 and artwork_id=$2 and product_id=$3",
          [store.tenant_id, art.id, item.productId],
        )
      ).rows[0];
      if (!product || !binding)
        throw new CommerceError(
          "O produto ou a compatibilidade da arte mudou. Refaça a seleção.",
          409,
        );
      const reusable = current.cart.find(
        (line) =>
          line.productId === product.id &&
          originals.some(
            (a) =>
              a.id === line.artworkId &&
              a.product_id === product.id &&
              (!item.crop ||
                a.initial_crop?.geometryHash === geometryHash(product)) &&
              sameLibraryFrame(a.initial_crop, item.crop),
          ) &&
          (!line.backArtworkId || line.backArtworkId === line.artworkId) &&
          !line.productionNotes?.trim() &&
          (line.preparation ?? "customer") === "customer" &&
          (!line.nfc || line.nfc.mode === "home"),
      );
      let artworkId = reusable?.artworkId;
      if (!artworkId) {
        const path = staged.find((s) => s.productId === product.id)!.path;
        const crop = item.crop
          ? { ...item.crop, geometryHash: geometryHash(product) }
          : binding.initial_crop?.geometryHash === geometryHash(product)
            ? binding.initial_crop
            : null;
        artworkId = (
          await client.query(
            `insert into commerce_artworks(tenant_id,session_id,product_id,storage_path,file_name,content_hash,library_artwork_id,library_version,initial_crop,editing_allowed)
          values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) returning id`,
            [
              store.tenant_id,
              session.id,
              product.id,
              path,
              art.file_name,
              art.content_hash,
              art.id,
              art.version,
              crop,
              art.editable,
            ],
          )
        ).rows[0].id as string;
        used.add(path);
      }
      additions.push(
        libraryKitLine(
          product,
          item.quantity,
          art.title,
          randomUUID(),
          artworkId,
        ),
      );
    }
    if (
      Number(
        (
          await client.query(
            "select count(*)::int as count from commerce_artworks where tenant_id=$1 and session_id=$2",
            [store.tenant_id, session.id],
          )
        ).rows[0].count,
      ) > 40
    )
      throw new CommerceError(
        "Limite de versões de arte atingido. Revise os itens do carrinho.",
        429,
      );
    const next = appendLibraryKit(current.cart, additions);
    const validated = cartSchema.safeParse({
      revision: current.revision,
      lines: next.lines,
      intent: input.intent,
    });
    if (!validated.success)
      throw new CommerceError(
        "O carrinho atingiu o limite de grupos. Revise os itens antes de adicionar o kit.",
        409,
      );
    await replaceCart(
      store,
      current,
      current.revision,
      validated.data.lines,
      input.intent,
      client,
    );
    const quote = calculateCart(
      additions.map((line) => ({
        ...line,
        artworkId: null,
        backArtworkId: null,
      })),
      freshProducts,
    );
    const result: LibraryKitResult = {
      lineIds: next.lineIds,
      quantity: input.items.reduce((sum, item) => sum + item.quantity, 0),
      models: input.items.length,
      items: quote.items.map(({ productId, name, quantity, totalCents }) => ({
        productId,
        name,
        quantity,
        totalCents,
      })),
      environment: store.payment_environment === "test" ? "test" : "production",
    };
    await client.query(
      "insert into commerce_library_cart_requests(tenant_id,session_id,request_id,request_hash,result) values($1,$2,$3,$4,$5)",
      [store.tenant_id, session.id, input.requestId, requestHash, result],
    );
    commitAttempted = true;
    await client.query("commit");
    transaction = false;
    committed = true;
    console.info("Commerce campaign kit added.", {
      tenantId: store.tenant_id,
      artworkId: art.id,
      requestId: input.requestId,
      models: result.models,
      quantity: result.quantity,
    });
    return result;
  } finally {
    if (transaction) await client.query("rollback").catch(() => {});
    client.release();
    // On an uncertain commit the receipt reconciles retries; do not remove files
    // that the successfully committed cart may already reference.
    if (!commitAttempted || committed)
      for (const file of staged)
        if (!committed || !used.has(file.path))
          await deleteArtworkObject(file.path);
  }
}
