import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentSession } from "@/lib/auth/session";
import { getServerEnv } from "@/lib/env/server";
import {
  decryptIntegrationCredentials,
  getIntegrationConnection,
  upsertIntegrationConnection
} from "@/repositories/integrations";
import type { MelhorEnvioCredentials, MelhorEnvioSettings } from "@/services/melhor-envio/types";
import { carrierIntegrationProfile } from "@/services/melhor-envio/access";
import { readCarrierHealth, invalidateCarrierHealth } from "@/repositories/melhor-envio-health";
import { checkCommerceOrigin, commerceFailure } from "@/services/commerce/http";
import { melhorEnvioServiceIdSchema } from "@/domain/shipping/melhor-envio-services";

const melhorEnvioSchema = z.object({
  environment: z.enum(["sandbox", "production"]).default("sandbox"),
  clientId: z.string().trim().min(1),
  clientSecret: z.string().trim().min(1),
  userAgent: z.string().trim().optional().nullable(),
  services: z.array(melhorEnvioServiceIdSchema).max(200).optional()
});

export async function GET() {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });
  try { await carrierIntegrationProfile(session.userId, session.tenantId); }
  catch (error) { return commerceFailure(error, "melhor_envio.settings.read"); }

  const connection = await getIntegrationConnection(session.userId, session.tenantId, "melhor_envio");
  if (!connection) {
    return NextResponse.json({
      ok: true,
      integration: {
        configured: false,
        connected: false,
        status: "disabled",
        redirectUri: defaultRedirectUri(),
        environment: "sandbox"
      }
    });
  }

  let credentials: MelhorEnvioCredentials = {};
  try {
    credentials = decryptIntegrationCredentials<MelhorEnvioCredentials>(connection);
  } catch {
    credentials = {};
  }

  const settings = connection.settings as MelhorEnvioSettings;
  const health = await readCarrierHealth(session.tenantId, false);
  return NextResponse.json({
    ok: true,
    integration: {
      configured: Boolean(credentials.clientId && credentials.clientSecret),
      authorized: Boolean(credentials.accessToken),
      connected: health.enabled && health.state === "connected",
      healthState: health.state,
      status: connection.status,
      redirectUri: settings.redirect_uri || defaultRedirectUri(),
      environment: settings.api_base_url?.includes("sandbox") ? "sandbox" : "production",
      clientIdTail: credentials.clientId ? credentials.clientId.slice(-6) : null
    }
  });
}

export async function POST(request: Request) {
  const session = await getCurrentSession();
  if (!session) return NextResponse.json({ ok: false }, { status: 401 });
  try { checkCommerceOrigin(request); await carrierIntegrationProfile(session.userId, session.tenantId, true); }
  catch (error) { return commerceFailure(error, "melhor_envio.settings.access"); }

  const body = await request.json().catch(() => null);
  const parsed = melhorEnvioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ ok: false, error: parsed.error.flatten() }, { status: 400 });
  }

  const previous = await getIntegrationConnection(session.userId, session.tenantId, "melhor_envio");
  const settings = { ...previous?.settings, ...buildSettings(parsed.data.environment, parsed.data.userAgent ?? undefined, parsed.data.services ?? previous?.settings.services as string[] | undefined) };
  let previousCredentials: MelhorEnvioCredentials = {};
  if (previous?.credentials_encrypted) {
    try {
      previousCredentials = decryptIntegrationCredentials<MelhorEnvioCredentials>(previous);
    } catch {
      previousCredentials = {};
    }
  }

  const sameApplication = previousCredentials.clientId === parsed.data.clientId && previousCredentials.clientSecret === parsed.data.clientSecret
    && (previous?.settings.environment ?? (String(previous?.settings.api_base_url).includes("sandbox") ? "sandbox" : "production")) === parsed.data.environment;
  const saved = await upsertIntegrationConnection(session.userId, session.tenantId, {
    provider: "melhor_envio",
    status: "active",
    settings,
    credentials: {
      ...(sameApplication ? previousCredentials : {}),
      clientId: parsed.data.clientId,
      clientSecret: parsed.data.clientSecret
    }
  });
  await invalidateCarrierHealth(session.tenantId, saved.credentials_encrypted);

  return NextResponse.json({ ok: true, redirectUri: settings.redirect_uri });
}

function buildSettings(environment: "sandbox" | "production", userAgent?: string | null, services?: string[]): MelhorEnvioSettings {
  const base =
    environment === "production"
      ? {
          app_base_url: "https://www.melhorenvio.com.br",
          api_base_url: "https://www.melhorenvio.com.br/api/v2"
        }
      : {
          app_base_url: "https://sandbox.melhorenvio.com.br",
          api_base_url: "https://sandbox.melhorenvio.com.br/api/v2"
        };

  return {
    ...base,
    environment,
    redirect_uri: defaultRedirectUri(),
    user_agent: userAgent || "Pricing Pro (contato@example.com)",
    services: services ?? []
  };
}

function defaultRedirectUri(): string {
  return `${getServerEnv().APP_URL.replace(/\/$/, "")}/api/melhor-envio/oauth/callback`;
}
