import sharp from "sharp";
import { z } from "zod";
import { getStudioAsset } from "@/repositories/studio";
import { studioAccess, studioFailure } from "@/services/artwork/studio-access";
import { decodeDataUrl } from "@/services/storage/artwork-storage";

export async function GET(
  request: Request,
  context: { params: Promise<{ assetId: string }> },
) {
  try {
    const session = await studioAccess();
    if (session instanceof Response) return session;
    const { assetId } = await context.params;
    const asset = await getStudioAsset(
      session.userId,
      session.tenantId,
      z.string().uuid().parse(assetId),
    );
    const file = decodeDataUrl(asset.data_url!);
    const download = new URL(request.url).searchParams.get("download") === "1";
    const bytes = download
      ? await sharp(Buffer.from(file.bytes))
          .png()
          .withMetadata({ density: 300 })
          .toBuffer()
      : Buffer.from(file.bytes);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "content-type": download ? "image/png" : file.contentType,
        "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        ...(download
          ? { "content-disposition": 'attachment; filename="arte-studio.png"' }
          : {}),
      },
    });
  } catch (error) {
    return studioFailure(error);
  }
}
