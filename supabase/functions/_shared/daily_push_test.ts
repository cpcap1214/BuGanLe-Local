import { deepEqual, equal, match } from "node:assert/strict";
import {
  createDailyPushHandler,
  type Digest,
  notificationMessage,
} from "./daily_push.ts";

const ready: Digest = {
  status: "ready",
  digest_date: "2026-09-04",
  batch_id: "batch-1",
  new_total: 18,
  partial: false,
};
const pair = await crypto.subtle.generateKey(
  {
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]),
    hash: "SHA-256",
  },
  true,
  ["sign", "verify"],
);
const pkcs8 = new Uint8Array(
  await crypto.subtle.exportKey("pkcs8", pair.privateKey),
);
const account = JSON.stringify({
  project_id: "example-project",
  client_email: "test@example.iam.gserviceaccount.com",
  private_key: `-----BEGIN PRIVATE KEY-----\n${
    btoa(String.fromCharCode(...pkcs8))
  }\n-----END PRIVATE KEY-----`,
});

function setup(options: {
  preview?: object;
  claim?: object;
  missingAccount?: boolean;
  fcmStatus?: number;
  timeout?: boolean;
} = {}) {
  const calls: { url: string; body: any }[] = [];
  const values: Record<string, string> = {
    DAILY_PUSH_SECRET: "test-secret",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "server-only-key",
    FIREBASE_SERVICE_ACCOUNT: options.missingAccount ? "" : account,
  };
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = init?.body instanceof URLSearchParams
      ? Object.fromEntries(init.body)
      : JSON.parse(String(init?.body));
    calls.push({ url, body });
    if (url.endsWith("/daily_job_digest")) {
      return Response.json(
        body.p_claim ? options.claim ?? ready : options.preview ?? ready,
      );
    }
    if (url === "https://oauth2.googleapis.com/token") {
      const [header, payload, signature] = body.assertion.split(".");
      equal(
        JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/")))
          .scope,
        "https://www.googleapis.com/auth/firebase.messaging",
      );
      equal(
        await crypto.subtle.verify(
          "RSASSA-PKCS1-v1_5",
          pair.publicKey,
          Uint8Array.from(
            atob(signature.replaceAll("-", "+").replaceAll("_", "/")),
            (c) => c.charCodeAt(0),
          ),
          new TextEncoder().encode(`${header}.${payload}`),
        ),
        true,
      );
      return Response.json({ access_token: "access-token" });
    }
    if (url.endsWith("/messages:send")) {
      if (options.timeout) throw new DOMException("Timeout", "TimeoutError");
      return Response.json({ name: "projects/example/messages/1" }, {
        status: options.fcmStatus ?? 200,
      });
    }
    if (url.endsWith("/finish_daily_job_push")) {
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected URL ${url}`);
  };
  return {
    calls,
    handler: createDailyPushHandler((name) => values[name], fetcher),
  };
}

function request(body: unknown = {}, token = "test-secret") {
  return new Request("https://example.test", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
}

Deno.test("ordinary app tokens cannot broadcast and malformed bodies are rejected", async () => {
  const { calls, handler } = setup();
  equal((await handler(request({}, "app-jwt"))).status, 401);
  equal((await handler(request({ dry_run: "false" }))).status, 400);
  equal((await handler(request(null))).status, 400);
  equal(calls.length, 0);
});

Deno.test("dry run previews exact text without OAuth, claiming, or sending", async () => {
  const { calls, handler } = setup({ missingAccount: true });
  const result = await (await handler(request({ dry_run: true }))).json();
  equal(result.dry_run, true);
  equal(result.message.notification.body, "新增了 18 個職缺，點開看看。");
  equal(calls.length, 1);
  equal(calls[0].body.p_claim, false);
});

Deno.test("no completed batch does not contact FCM", async () => {
  const { calls, handler } = setup({ preview: { status: "crawl_running" } });
  equal((await (await handler(request())).json()).status, "crawl_running");
  equal(calls.length, 1);
});

Deno.test("signed OAuth and atomic claim precede the single topic broadcast", async () => {
  const { calls, handler } = setup();
  const response = await handler(request());
  equal(response.status, 200);
  equal((await response.json()).status, "sent");
  deepEqual(calls.map((c) => c.url.split("/").at(-1)), [
    "daily_job_digest",
    "token",
    "daily_job_digest",
    "messages:send",
    "finish_daily_job_push",
  ]);
  equal(calls[2].body.p_claim, true);
  equal(calls[3].body.message.topic, "daily-jobs-taiwan");
  equal(calls[3].body.message.data.type, "daily_jobs");
  equal(calls[4].body.p_message_id, "projects/example/messages/1");
});

Deno.test("another invocation that already claimed today prevents a second send", async () => {
  const { calls, handler } = setup({ claim: { status: "already_claimed" } });
  equal((await (await handler(request())).json()).status, "already_claimed");
  equal(calls.some((c) => c.url.endsWith("/messages:send")), false);
});

Deno.test("missing Firebase configuration does not consume today's send", async () => {
  const { calls, handler } = setup({ missingAccount: true });
  equal((await handler(request())).status, 500);
  equal(calls.length, 1);
});

Deno.test("provider rejection records failure without retrying", async () => {
  const { calls, handler } = setup({ fcmStatus: 403 });
  const response = await handler(request());
  equal(response.status, 500);
  equal((await response.json()).requires_review, true);
  equal(calls.at(-1)?.body.p_message_id, null);
  equal(calls.filter((c) => c.url.endsWith("/messages:send")).length, 1);
});

Deno.test("uncertain network result keeps the reserved send for manual review", async () => {
  const { calls, handler } = setup({ timeout: true });
  const response = await handler(request());
  equal((await response.json()).requires_review, true);
  equal(calls.some((c) => c.url.endsWith("/finish_daily_job_push")), false);
});

Deno.test("counts use the same copy regardless of source coverage and keep a daily collapse key", () => {
  for (const partial of [false, true]) {
    for (const [new_total, body] of [
      [0, "本次沒有新增職缺。"],
      [18, "新增了 18 個職缺，點開看看。"],
    ] as const) {
      const message = notificationMessage({ ...ready, new_total, partial });
      equal(message.notification.body, body);
      equal(message.apns.headers["apns-collapse-id"], "daily-jobs-2026-09-04");
      match(message.android.notification.tag, /2026-09-04$/);
    }
  }
});
