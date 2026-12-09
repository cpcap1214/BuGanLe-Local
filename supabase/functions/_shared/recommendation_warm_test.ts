import { createRecommendationWarmHandler } from "./recommendation_warm.ts";
import type { WarmOutcome } from "./recommendation_pipeline.ts";

function assert(value: unknown, message = "assertion failed"): asserts value {
  if (!value) throw new Error(message);
}

const env = (name: string) => name === "DAILY_PUSH_SECRET" ? "s3cret" : undefined;
const config = {
  enabled: true, algorithm_version: "v1", taxonomy_version: "v1",
  embedding_model: "m", embedding_dimensions: 512, result_cache_enabled: true,
};

/** Queue double: hands out whatever is still pending, like the SQL function. */
function queue(targets: Array<{ user_id: string; recent_only: boolean }>, overrides: Partial<typeof config> = {}) {
  const pending = new Map(targets.map((t) => [`${t.user_id}:${t.recent_only}`, t]));
  const rpcLimits: number[] = [];
  const activeDays: unknown[] = [];
  const db = {
    from(table: string) {
      assert(table === "recommendation_config");
      const chain = {
        select: () => chain,
        eq: () => chain,
        single: () => Promise.resolve({ data: { ...config, ...overrides }, error: null }),
      };
      return chain;
    },
    rpc(name: string, args: { p_limit: number; p_active_days?: number }) {
      assert(name === "recommendation_warm_targets");
      rpcLimits.push(args.p_limit);
      activeDays.push(args.p_active_days);
      return Promise.resolve({ data: [...pending.values()].slice(0, args.p_limit), error: null });
    },
  };
  return { db, pending, rpcLimits, activeDays };
}

function post(body: unknown = {}, secret = "s3cret") {
  return new Request("http://warm", {
    method: "POST",
    headers: { authorization: `Bearer ${secret}` },
    body: JSON.stringify(body),
  });
}

const users = (n: number) =>
  Array.from({ length: n }, (_, i) => [
    { user_id: `u${i}`, recent_only: true },
    { user_id: `u${i}`, recent_only: false },
  ]).flat();

Deno.test("rejects other methods, a wrong secret and malformed bodies", async () => {
  const { db } = queue([]);
  const handler = createRecommendationWarmHandler(db, env, { ensure: () => Promise.resolve("computed") });
  assert((await handler(new Request("http://warm"))).status === 405);
  assert((await handler(post({}, "wrong"))).status === 401);
  assert((await handler(post({}, "s3cret-longer"))).status === 401);
  const noSecret = createRecommendationWarmHandler(db, () => undefined);
  assert((await noSecret(post({}, ""))).status === 401, "an unset secret never authorizes");
  assert((await handler(post([]))).status === 400);
  assert((await handler(post({ dry_run: "yes" }))).status === 400);
});

Deno.test("does nothing while recommendations or the cache are disabled", async () => {
  let calls = 0;
  const ensure = () => { calls += 1; return Promise.resolve("computed" as WarmOutcome); };
  for (const [overrides, status] of [[{ enabled: false }, "disabled"], [{ result_cache_enabled: false }, "cache_disabled"]] as const) {
    const { db, rpcLimits } = queue(users(2), overrides);
    const body = await (await createRecommendationWarmHandler(db, env, { ensure })(post())).json();
    assert(body.status === status, body.status);
    assert(rpcLimits.length === 0);
  }
  assert(calls === 0);
});

Deno.test("drains the queue and reports outcomes", async () => {
  const { db, pending } = queue(users(5));
  const seen: string[] = [];
  const ensure = (_: unknown, userId: string, __: unknown, recentOnly: boolean) => {
    seen.push(`${userId}:${recentOnly}`);
    pending.delete(`${userId}:${recentOnly}`);
    return Promise.resolve((userId === "u4" ? "no_profile" : recentOnly ? "computed" : "fresh") as WarmOutcome);
  };
  const handler = createRecommendationWarmHandler(db, env, { ensure, batchSize: 3, concurrency: 2, maxTargets: 20 });
  const body = await (await handler(post())).json();
  assert(body.status === "complete", JSON.stringify(body));
  assert(body.computed === 4 && body.fresh === 4 && body.no_profile === 2 && body.failed === 0, JSON.stringify(body));
  assert(new Set(seen).size === 10 && seen.length === 10, "each target once");
});

Deno.test("a failing target is attempted once per run and does not block the rest", async () => {
  const { db, pending } = queue(users(3));
  let attemptsForBroken = 0;
  const ensure = (_: unknown, userId: string, __: unknown, recentOnly: boolean) => {
    if (userId === "u0") {
      attemptsForBroken += 1;
      return Promise.reject(new Error("boom")); // stays in the queue
    }
    pending.delete(`${userId}:${recentOnly}`);
    return Promise.resolve("computed" as WarmOutcome);
  };
  const body = await (await createRecommendationWarmHandler(db, env, { ensure, batchSize: 2 })(post())).json();
  assert(body.status === "complete", JSON.stringify(body));
  assert(body.failed === 2 && body.computed === 4, JSON.stringify(body));
  assert(attemptsForBroken === 2, "both windows of the broken user, once each");
});

Deno.test("stops starting work when the time budget is spent", async () => {
  const { db, pending } = queue(users(20));
  let now = 0;
  const ensure = (_: unknown, userId: string, __: unknown, recentOnly: boolean) => {
    now += 10;
    pending.delete(`${userId}:${recentOnly}`);
    return Promise.resolve("computed" as WarmOutcome);
  };
  const handler = createRecommendationWarmHandler(db, env, {
    ensure, clock: () => now, budgetMs: 55, concurrency: 1, batchSize: 4,
  });
  const body = await (await handler(post())).json();
  assert(body.status === "partial", JSON.stringify(body));
  assert(body.computed === 6, JSON.stringify(body));
  assert(pending.size === 34);
});

Deno.test("aborts when the cache itself is unavailable", async () => {
  const { db } = queue(users(10));
  let calls = 0;
  const ensure = () => { calls += 1; return Promise.resolve("cache_unavailable" as WarmOutcome); };
  const body = await (await createRecommendationWarmHandler(db, env, { ensure, concurrency: 1 })(post())).json();
  assert(body.status === "aborted", JSON.stringify(body));
  assert(calls === 1);
});

Deno.test("dry run reports pending work without computing", async () => {
  const { db, rpcLimits, activeDays } = queue(users(4));
  let calls = 0;
  const ensure = () => { calls += 1; return Promise.resolve("computed" as WarmOutcome); };
  const body = await (await createRecommendationWarmHandler(db, env, { ensure })(post({ dry_run: true }))).json();
  assert(body.status === "dry_run" && body.pending === 8 && body.pending_capped === false, JSON.stringify(body));
  assert(calls === 0);
  assert(rpcLimits[0] === 500);
  assert(activeDays.length > 0 && activeDays.every((days) => days === 7), `active window: ${activeDays}`);
});

Deno.test("an empty body is accepted as a normal run", async () => {
  const { db } = queue([]);
  const handler = createRecommendationWarmHandler(db, env, { ensure: () => Promise.resolve("computed") });
  const response = await handler(new Request("http://warm", { method: "POST", headers: { authorization: "Bearer s3cret" } }));
  const body = await response.json();
  assert(body.status === "complete" && body.computed === 0, JSON.stringify(body));
});

Deno.test("by default each call handles at most 10 targets, one at a time", async () => {
  const { db, pending, rpcLimits } = queue(users(15));
  let calls = 0;
  let inFlight = 0;
  let maxInFlight = 0;
  const ensure = async (_: unknown, userId: string, __: unknown, recentOnly: boolean) => {
    calls += 1;
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 1));
    inFlight -= 1;
    pending.delete(`${userId}:${recentOnly}`);
    return "computed" as WarmOutcome;
  };
  const handler = createRecommendationWarmHandler(db, env, { ensure });
  const first = await (await handler(post())).json();
  assert(first.status === "partial" && first.computed === 10, JSON.stringify(first));
  assert(calls === 10 && pending.size === 20);
  assert(maxInFlight === 1, `concurrency ${maxInFlight}`);
  assert(rpcLimits.every((limit) => limit <= 10), `over-fetched: ${rpcLimits}`);
  // Repeated cron calls drain the rest.
  for (let i = 0; i < 2; i += 1) await handler(post());
  const remaining = (): number => pending.size;
  const total = (): number => calls;
  assert(remaining() === 0 && total() === 30, `${remaining()} left after ${total()} calls`);
});

Deno.test("a database statement timeout stops the call immediately", async () => {
  const { db, pending } = queue(users(10));
  let calls = 0;
  const ensure = (_: unknown, userId: string, __: unknown, recentOnly: boolean) => {
    calls += 1;
    if (calls === 3) {
      return Promise.reject(new Error("candidates: canceling statement due to statement timeout"));
    }
    pending.delete(`${userId}:${recentOnly}`);
    return Promise.resolve("computed" as WarmOutcome);
  };
  const body = await (await createRecommendationWarmHandler(db, env, { ensure })(post())).json();
  assert(body.status === "backoff", JSON.stringify(body));
  assert(body.computed === 2 && body.failed === 1, JSON.stringify(body));
  assert(calls === 3, "no further targets after the timeout");
  assert(pending.size === 18, "the timed-out target stays queued for the next tick");
});

Deno.test("timeouts are recognised by SQLSTATE too; other errors do not back off", async () => {
  for (const [message, status, expectedCalls] of [
    ['{"code":"57014","message":"canceling statement"}', "backoff", 1],
    ["job features: permission denied", "partial", 10],
  ] as const) {
    const { db } = queue(users(10));
    let calls = 0;
    const ensure = () => { calls += 1; return Promise.reject(new Error(message)); };
    const body = await (await createRecommendationWarmHandler(db, env, { ensure })(post())).json();
    assert(body.status === status, `${message}: ${JSON.stringify(body)}`);
    assert(calls === expectedCalls, `${message}: ${calls} calls`);
  }
});
