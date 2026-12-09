import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { eraseThirdPartyData, revokeAppleCode } from "./account_erasure.ts";
Deno.test("erasure requests events and recordings for only authenticated user", async () => {
  const calls: {url:string;init?:RequestInit}[]=[];
  const fetcher = ((url: string, init?:RequestInit) => { calls.push({url,init}); return Promise.resolve(calls.length===1 ? Response.json({deletion_errors:[],events_queued_for_deletion:true}, {status:202}) : new Response(null,{status:404})); }) as typeof fetch;
  await eraseThirdPartyData("user/a", {posthogKey:"private",posthogProject:"123",revenuecatKey:"secret"},fetcher);
  assertEquals(JSON.parse(calls[0].init!.body as string), {distinct_ids:["user/a"],delete_events:true,delete_recordings:true,keep_person:false});
  assertEquals(calls[1].url.endsWith("user%2Fa"),true);
});
Deno.test("missing credentials or partial provider deletion must fail", async () => {
  await assertRejects(()=>eraseThirdPartyData("user",{}),Error,"erasure_configuration_missing");
  await assertRejects(()=>eraseThirdPartyData("user",{posthogKey:"k",posthogProject:"1",revenuecatKey:"r"}, (()=>Promise.resolve(Response.json({deletion_errors:[{}],events_queued_for_deletion:true}))) as typeof fetch),Error,"posthog_erasure_not_accepted");
  await assertRejects(()=>revokeAppleCode("code","sub",{}),Error,"apple_configuration_missing");
});

Deno.test("Apple erasure verifies the account before revoking its exchanged token", async () => {
  const { generateKeyPair, exportJWK, exportPKCS8, SignJWT } = await import("npm:jose@6.1.3");
  const signing = await generateKeyPair("ES256", { extractable: true });
  const apple = await generateKeyPair("RS256");
  const publicKey = { ...await exportJWK(apple.publicKey), kid: "test-apple", alg: "RS256", use: "sig" };
  const idToken = await new SignJWT({}).setProtectedHeader({ alg: "RS256", kid: "test-apple" })
    .setIssuer("https://appleid.apple.com").setAudience("com.test.app").setSubject("apple-user")
    .setIssuedAt().setExpirationTime("5m").sign(apple.privateKey);
  const originalFetch = globalThis.fetch;
  const revoked: URLSearchParams[] = [];
  globalThis.fetch = (() => Promise.resolve(Response.json({ keys: [publicKey] }))) as typeof fetch;
  const fetcher = ((url: string, init: RequestInit) => {
    if (url.endsWith("/token")) return Promise.resolve(Response.json({ id_token: idToken, refresh_token: "test-refresh" }));
    revoked.push(init.body as URLSearchParams);
    return Promise.resolve(new Response(null, { status: 200 }));
  }) as typeof fetch;
  const config = { appleKey: await exportPKCS8(signing.privateKey), appleKeyId: "test-key", appleTeamId: "test-team", appleClientId: "com.test.app" };
  try {
    await assertRejects(() => revokeAppleCode("test-code", "different-user", config, fetcher), Error, "apple_identity_mismatch");
    assertEquals(revoked.length, 0);
    await revokeAppleCode("test-code", "apple-user", config, fetcher);
    assertEquals(revoked.length, 1);
    assertEquals(revoked[0].get("token"), "test-refresh");
    assertEquals(revoked[0].get("token_type_hint"), "refresh_token");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
