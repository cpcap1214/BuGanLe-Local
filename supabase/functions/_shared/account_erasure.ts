import { createRemoteJWKSet, importPKCS8, jwtVerify, SignJWT } from "npm:jose@6.1.3";

export type ErasureConfig = {
  posthogKey?: string; posthogProject?: string; revenuecatKey?: string;
  appleKey?: string; appleKeyId?: string; appleTeamId?: string; appleClientId?: string;
};
const appleKeys = createRemoteJWKSet(new URL("https://appleid.apple.com/auth/keys"));
const request = (fetcher: typeof fetch, url: string, init: RequestInit) => fetcher(url, { ...init, signal: AbortSignal.timeout(15000) });

export async function eraseThirdPartyData(userId: string, config: ErasureConfig, fetcher: typeof fetch = fetch) {
  if (!config.posthogKey || !config.posthogProject || !config.revenuecatKey) throw new Error("erasure_configuration_missing");
  const result = await request(fetcher, `https://us.posthog.com/api/projects/${encodeURIComponent(config.posthogProject)}/persons/bulk_delete/`, {
    method: "POST", headers: { Authorization: `Bearer ${config.posthogKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ distinct_ids: [userId], delete_events: true, delete_recordings: true, keep_person: false }),
  });
  if (!result.ok) throw new Error("posthog_erasure_failed");
  const body = await result.json();
  if (!Array.isArray(body.deletion_errors) || body.deletion_errors.length > 0 || (body.persons_found !== 0 && body.events_queued_for_deletion !== true)) throw new Error("posthog_erasure_not_accepted");
  const rc = await request(fetcher, `https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    method: "DELETE", headers: { Authorization: `Bearer ${config.revenuecatKey}` },
  });
  if (!rc.ok && rc.status !== 404) throw new Error("revenuecat_erasure_failed");
}

export async function revokeAppleCode(code: string, subject: string, config: ErasureConfig, fetcher: typeof fetch = fetch) {
  if (!config.appleKey || !config.appleKeyId || !config.appleTeamId || !config.appleClientId) throw new Error("apple_configuration_missing");
  const key = await importPKCS8(config.appleKey.replace(/\\n/g, "\n"), "ES256");
  const secret = await new SignJWT({}).setProtectedHeader({ alg: "ES256", kid: config.appleKeyId })
    .setIssuer(config.appleTeamId).setSubject(config.appleClientId).setAudience("https://appleid.apple.com")
    .setIssuedAt().setExpirationTime("5m").sign(key);
  const tokensResponse = await request(fetcher, "https://appleid.apple.com/auth/token", {
    method: "POST", body: new URLSearchParams({ client_id: config.appleClientId, client_secret: secret, code, grant_type: "authorization_code" }),
  });
  if (!tokensResponse.ok) throw new Error("apple_exchange_failed");
  const tokens = await tokensResponse.json();
  const { payload } = await jwtVerify(tokens.id_token, appleKeys, { issuer: "https://appleid.apple.com", audience: config.appleClientId });
  if (payload.sub !== subject) throw new Error("apple_identity_mismatch");
  if (typeof tokens.refresh_token !== "string") throw new Error("apple_token_missing");
  const revoked = await request(fetcher, "https://appleid.apple.com/auth/revoke", {
    method: "POST", body: new URLSearchParams({ client_id: config.appleClientId, client_secret: secret, token: tokens.refresh_token, token_type_hint: "refresh_token" }),
  });
  if (!revoked.ok) throw new Error("apple_revoke_failed");
}
