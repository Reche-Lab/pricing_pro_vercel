import { NextResponse } from "next/server";
import { z } from "zod";
import { studioDocumentSchema } from "@/domain/artwork/creation-studio";
import {
  listStudioProjects,
  saveStudioProject,
  studioVersions,
} from "@/repositories/studio";
import { studioAccess, studioFailure } from "@/services/artwork/studio-access";

export async function GET(request: Request) {
  try {
    const session = await studioAccess();
    if (session instanceof Response) return session;
    const id = new URL(request.url).searchParams.get("versions");
    return NextResponse.json(
      id
        ? {
            versions: await studioVersions(
              session.userId,
              session.tenantId,
              z.string().uuid().parse(id),
            ),
          }
        : {
            projects: await listStudioProjects(
              session.userId,
              session.tenantId,
            ),
          },
      { headers: { "cache-control": "private, no-store" } },
    );
  } catch (error) {
    return studioFailure(error);
  }
}
export async function PUT(request: Request) {
  try {
    const session = await studioAccess(true);
    if (session instanceof Response) return session;
    const input = z
      .object({
        id: z.string().uuid(),
        revision: z.number().int().min(0),
        document: studioDocumentSchema,
      })
      .parse(await request.json());
    return NextResponse.json(
      await saveStudioProject(
        session.userId,
        session.tenantId,
        input.id,
        input.revision,
        input.document,
      ),
    );
  } catch (error) {
    return studioFailure(error);
  }
}
