export const DAILY_JOBS_TOPIC = "daily-jobs-taiwan";

export interface Digest {
  status: string;
  digest_date: string;
  batch_id: string;
  new_total: number;
  partial: boolean;
}

export function notificationMessage(digest: Digest) {
  if (!Number.isInteger(digest.new_total) || digest.new_total < 0) {
    throw new Error("Invalid new job count");
  }
  const body = digest.new_total === 0
    ? "本次沒有新增職缺。"
    : `新增了 ${digest.new_total} 個職缺，點開看看。`;
  return {
    topic: DAILY_JOBS_TOPIC,
    notification: {
      title: "今日職缺更新",
      body,
    },
    data: {
      type: "daily_jobs",
      date: digest.digest_date,
      batch_id: digest.batch_id,
      new_total: String(digest.new_total),
    },
    android: {
      ttl: "14400s",
      notification: { tag: `daily-jobs-${digest.digest_date}` },
    },
    apns: {
      headers: {
        "apns-collapse-id": `daily-jobs-${digest.digest_date}`,
        "apns-expiration": String(Math.floor(Date.now() / 1000) + 14400),
      },
      payload: { aps: { sound: "default" } },
    },
  };
}

export interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function googleAccessToken(
  account: ServiceAccount,
  fetcher: typeof fetch,
) {
  const encode = (value: unknown) =>
    base64url(new TextEncoder().encode(JSON.stringify(value)));
  const issued = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: "RS256", typ: "JWT" })}.${
    encode({
      iss: account.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: issued,
      exp: issued + 3600,
    })
  }`;
  const pem = account.private_key.replace(/-----[^-]+-----|\s/g, "");
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(atob(pem), (c) => c.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(unsigned),
  );
  const response = await fetcher("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${base64url(new Uint8Array(signature))}`,
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`Google OAuth failed (${response.status})`);
  const token = await response.json();
  if (typeof token.access_token !== "string") {
    throw new Error("Missing access token");
  }
  return token.access_token as string;
}

export function createDailyPushHandler(
  env: (name: string) => string | undefined,
  fetcher: typeof fetch = fetch,
) {
  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405 });
    }
    const secret = env("DAILY_PUSH_SECRET");
    if (
      !secret || request.headers.get("authorization") !== `Bearer ${secret}`
    ) {
      return new Response("Unauthorized", { status: 401 });
    }
    let body: { dry_run?: boolean };
    try {
      body = await request.json();
      if (
        !body || typeof body !== "object" || Array.isArray(body) ||
        (body.dry_run !== undefined && typeof body.dry_run !== "boolean")
      ) {
        throw new Error("Invalid body");
      }
    } catch {
      return new Response(
        "Expected a JSON object with optional dry_run boolean",
        { status: 400 },
      );
    }
    let claimed: Digest | undefined;
    async function rpc(
      name: string,
      args: Record<string, unknown>,
    ): Promise<any> {
      const url = env("SUPABASE_URL");
      const key = env("SUPABASE_SERVICE_ROLE_KEY");
      if (!url || !key) throw new Error("Missing Supabase configuration");
      const response = await fetcher(`${url}/rest/v1/rpc/${name}`, {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(args),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        throw new Error(`Database RPC failed (${response.status})`);
      }
      const text = await response.text();
      return text ? JSON.parse(text) : null;
    }
    try {
      const preview: Digest = await rpc("daily_job_digest", { p_claim: false });
      if (preview.status !== "ready") return Response.json(preview);
      if (body.dry_run === true) {
        return Response.json({
          ...preview,
          dry_run: true,
          message: notificationMessage(preview),
        });
      }
      const account: ServiceAccount = JSON.parse(
        env("FIREBASE_SERVICE_ACCOUNT") || "{}",
      );
      if (
        !account.project_id || !account.client_email || !account.private_key
      ) {
        throw new Error("Missing Firebase service account");
      }
      // Obtain credentials before reserving the daily send.
      const accessToken = await googleAccessToken(account, fetcher);
      const digest: Digest = await rpc("daily_job_digest", { p_claim: true });
      if (digest.status !== "ready") return Response.json(digest);
      claimed = digest;
      const response = await fetcher(
        `https://fcm.googleapis.com/v1/projects/${
          encodeURIComponent(account.project_id)
        }/messages:send`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ message: notificationMessage(digest) }),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (!response.ok) {
        await rpc("finish_daily_job_push", {
          p_date: digest.digest_date,
          p_message_id: null,
        });
        throw new Error(`FCM rejected push (${response.status})`);
      }
      const result = await response.json();
      if (typeof result.name !== "string") {
        throw new Error("Missing FCM message ID");
      }
      await rpc("finish_daily_job_push", {
        p_date: digest.digest_date,
        p_message_id: result.name,
      });
      return Response.json({
        status: "sent",
        date: digest.digest_date,
        new_total: digest.new_total,
      });
    } catch (error) {
      // No token, service account, request body, or provider response in logs.
      console.error("Daily push failed", {
        requires_review: claimed !== undefined,
        error_type: error instanceof Error ? error.name : "Unknown",
      });
      return Response.json({
        error: "Daily push failed",
        requires_review: claimed !== undefined,
      }, { status: 500 });
    }
  };
}
