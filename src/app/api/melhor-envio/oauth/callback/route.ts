import { NextResponse } from "next/server";
import {
  consumeOAuthState,
  decryptIntegrationCredentials,
  getIntegrationConnection,
  logIntegrationEvent,
  updateIntegrationCredentials
} from "@/repositories/integrations";
import { exchangeMelhorEnvioAuthorizationCode } from "@/services/melhor-envio/melhor-envio";
import type { MelhorEnvioCredentials, MelhorEnvioSettings } from "@/services/melhor-envio/types";
import { melhorEnvioOAuthReturnPath } from "@/lib/melhor-envio/oauth-return";
import { carrierIntegrationProfile } from "@/services/melhor-envio/access";
import { canonicalMelhorEnvioSettings, credentialsFromToken } from "@/services/melhor-envio/token-lifecycle";
import { invalidateCarrierHealth } from "@/repositories/melhor-envio-health";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");

  if (!state) return redirectWithStatus(request, "error", "missing_code_or_state");

  const oauthState = await consumeOAuthState(state, "melhor_envio");
  if (!oauthState) return redirectWithStatus(request, "error", "invalid_or_expired_state");
  if (error || !code) return redirectWithStatus(request, "error", error ?? "missing_code_or_state", oauthState.redirect_path);

  const connection = await getIntegrationConnection(oauthState.user_id, oauthState.tenant_id, "melhor_envio");
  if (!connection) return redirectWithStatus(request, "error", "integration_not_configured", oauthState.redirect_path);

  try {
    await carrierIntegrationProfile(oauthState.user_id, oauthState.tenant_id, true);
    const currentCredentials = decryptIntegrationCredentials<MelhorEnvioCredentials>(connection);
    const settings = canonicalMelhorEnvioSettings(connection.settings as MelhorEnvioSettings);
    const token = await exchangeMelhorEnvioAuthorizationCode(code, settings, currentCredentials);
    const nextCredentials = credentialsFromToken(currentCredentials, token);

    const saved = await updateIntegrationCredentials(oauthState.user_id, oauthState.tenant_id, {
      provider: "melhor_envio",
      credentials: nextCredentials,
      status: "active"
    });
    await invalidateCarrierHealth(oauthState.tenant_id, saved.credentials_encrypted);
    await logIntegrationEvent(oauthState.user_id, oauthState.tenant_id, {
      provider: "melhor_envio",
      operation: "oauth.authorization_code",
      status: "success",
      metadata: {
        tokenType: token.token_type,
        expiresIn: token.expires_in,
        scope: token.scope
      }
    });

    return redirectWithStatus(request, "connected", undefined, oauthState.redirect_path);
  } catch (callbackError) {
    await logIntegrationEvent(oauthState.user_id, oauthState.tenant_id, {
      provider: "melhor_envio",
      operation: "oauth.authorization_code",
      status: "error",
      message: callbackError instanceof Error ? callbackError.message : "Unknown Melhor Envio OAuth error"
    });
    return redirectWithStatus(
      request,
      "error",
      "authorization_failed",
      oauthState.redirect_path
    );
  }
}

function redirectWithStatus(request: Request, status: "connected" | "error", message?: string, redirectPath?: string | null) {
  const target = new URL(melhorEnvioOAuthReturnPath(redirectPath), request.url);
  target.searchParams.set("melhor_envio", status);
  if (message) target.searchParams.set("message", message.slice(0, 140));
  return NextResponse.redirect(target);
}
