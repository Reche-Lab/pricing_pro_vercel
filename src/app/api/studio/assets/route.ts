import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { NextResponse } from "next/server";
import { z } from "zod";
import { insertStudioAsset, StudioError } from "@/repositories/studio";
import { normalizePublicArtworkUpload } from "@/services/artwork/public-upload";
import { studioAccess, studioFailure } from "@/services/artwork/studio-access";
import {
  deleteArtworkObject,
  encodeDataUrl,
  uploadArtworkObject,
} from "@/services/storage/artwork-storage";

export async function POST(request: Request) {
  let path: string | null = null;
  try {
    const session = await studioAccess(true);
    if (session instanceof Response) return session;
    const input = z
      .object({
        dataUrl: z.string().max(4_300_000),
        mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
        fileSize: z
          .number()
          .int()
          .positive()
          .max(3 * 1024 * 1024),
        fileName: z.string().min(1).max(180),
      })
      .parse(await request.json());
    const file = await normalizePublicArtworkUpload({
      dataUrl: input.dataUrl,
      declaredMimeType: input.mimeType,
      declaredSize: input.fileSize,
      originalFileName: input.fileName,
    }).catch(() => {
      throw new StudioError(
        "Não foi possível abrir esta imagem. Envie um PNG, JPEG ou WebP válido de até 3 MB.",
      );
    });
    if (file.fileSize > 3 * 1024 * 1024) {
      file.bytes = await sharp(file.bytes).webp({ quality: 94 }).toBuffer();
      file.fileSize = file.bytes.length;
      file.dataUrl = encodeDataUrl(file.contentType, file.bytes);
      if (file.fileSize > 3 * 1024 * 1024)
        throw new StudioError(
          "A imagem continua muito grande após a otimização. Envie uma imagem menor.",
        );
    }
    const dimensions = await sharp(file.bytes).metadata();
    const id = randomUUID();
    path = await uploadArtworkObject({
      path: `${session.tenantId}/studio/${id}.webp`,
      bytes: file.bytes,
      contentType: file.contentType,
    });
    const asset = await insertStudioAsset(
      session.userId,
      session.tenantId,
      {
        file_name: file.fileName,
        mime_type: file.contentType,
        file_size: file.fileSize,
        width: dimensions.width!,
        height: dimensions.height!,
        storage_path: path,
        data_url: path ? null : file.dataUrl,
      },
      id,
    );
    return NextResponse.json({ asset }, { status: 201 });
  } catch (error) {
    await deleteArtworkObject(path);
    return studioFailure(error);
  }
}
