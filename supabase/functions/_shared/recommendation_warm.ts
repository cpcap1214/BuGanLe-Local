import {
  ensureCachedSelection,
  loadConfig,
  safeError,
  type WarmOutcome,
} from "./recommendation_pipeline.ts";

export interface WarmOptions {
  /** Stop starting new work after this long; cron calls again for the rest. */
  budgetMs?: number;
  /**
   * Targets attempted per call. Each target scores ~300 candidates;
   * a call that processed ~50 hit the Edge Function compute limit
   * (WORKER_RESOURCE_LIMIT) in production, so keep calls small and frequent.
   */
  maxTargets?: number;
  concurrency?: number;
  batchSize?: number;
  clock?: () => number;
  ensure?: typeof ensureCachedSelection;
}

interface Target {
  user_id: string;
  recent_only: boolean;
}

type Stats = Record<WarmOutcome | "failed", number>;

/** Matches the cap in recommendation_warm_targets. */
const MAX_TARGETS = 500;

/**
 * Warm only users who saw recommendations this week. At the SQL default of 30
 * days the queue held ~630 (user, window) pairs a night while ~20 users a day
 * open the feed, and the recomputes were the project's largest egress source
 * (Nov 2026). Anyone outside the window still gets a fresh result on read.
 */
export const WARM_ACTIVE_DAYS = 7;

/**
 * Nightly precompute of recommendation selections. Scheduled by pg_cron with
 * the existing daily push secret; app JWTs cannot trigger it. Each call drains
 * recommendation_warm_targets until the queue is empty or the time budget is
 * spent, so overlapping or repeated calls are harmless.
 */
export function createRecommendationWarmHandler(
  db: any,
  env: (name: string) => string | undefined,
  options: WarmOptions = {},
) {
  const budgetMs = options.budgetMs ?? 90_000;
  // The database is a burstable Micro instance. A sustained 3-way warm load
  // exhausted its CPU burst after ~6 minutes and the all-time candidate RPC
  // then exceeded the 8 s statement timeout, so stay sequential and small:
  // 10 targets per minutely call still covers ~1,200 targets per night.
  const concurrency = options.concurrency ?? 1;
  const batchSize = options.batchSize ?? 10;
  const maxTargets = options.maxTargets ?? 10;
  const clock = options.clock ?? (() => Date.now());
  const ensure = options.ensure ?? ensureCachedSelection;

  return async (request: Request): Promise<Response> => {
    if (request.method !== "POST") {
      return new Response("Method not allowed", { status: 405, headers: { Allow: "POST" } });
    }
    const secret = env("DAILY_PUSH_SECRET");
    if (!secret || !sameSecret(request.headers.get("authorization") ?? "", `Bearer ${secret}`)) {
      return new Response("Unauthorized", { status: 401 });
    }
    let dryRun = false;
    try {
      const text = await request.text();
      const body = text ? JSON.parse(text) : {};
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
      if (body.dry_run !== undefined && typeof body.dry_run !== "boolean") throw new Error();
      dryRun = body.dry_run === true;
    } catch {
      return new Response("Expected a JSON object with optional dry_run boolean", { status: 400 });
    }

    const started = clock();
    try {
      const config = await loadConfig(db);
      if (!config.enabled) return Response.json({ status: "disabled" });
      if (config.result_cache_enabled !== true) return Response.json({ status: "cache_disabled" });

      if (dryRun) {
        const targets = await fetchTargets(db, MAX_TARGETS);
        return Response.json({ status: "dry_run", pending: targets.length, pending_capped: targets.length === MAX_TARGETS });
      }

      const stats: Stats = { computed: 0, fresh: 0, no_profile: 0, cache_unavailable: 0, failed: 0 };
      const attempted = new Set<string>();
      const deadline = started + budgetMs;
      let complete = false;
      let aborted = false;
      let backedOff = false;
      const hasRoom = () => !aborted && clock() < deadline && attempted.size < maxTargets;
      while (hasRoom()) {
        // Targets that failed earlier in this run stay at the head of the
        // queue; over-fetch by that many so they cannot hide the rest.
        const limit = Math.min(Math.min(batchSize, maxTargets - attempted.size) + attempted.size, MAX_TARGETS);
        const fetched = await fetchTargets(db, limit);
        const batch = fetched.filter((target) => !attempted.has(targetKey(target)));
        if (!batch.length) {
          // Exhausted only if the queue returned fewer rows than requested.
          complete = fetched.length < limit;
          break;
        }
        let next = 0;
        const worker = async () => {
          while (hasRoom() && next < batch.length) {
            const target = batch[next++];
            attempted.add(targetKey(target));
            try {
              const outcome = await ensure(db, target.user_id, config, target.recent_only);
              stats[outcome] += 1;
              // The cache itself is unusable (e.g. migration not applied):
              // every further target would fail the same way.
              if (outcome === "cache_unavailable") aborted = true;
            } catch (error) {
              stats.failed += 1;
              console.warn("recommendation warm failed", safeError(error));
              // The database is overloaded; stop adding load and let the
              // next cron tick retry once it has recovered.
              if (isDatabaseTimeout(error)) {
                backedOff = true;
                aborted = true;
              }
            }
          }
        };
        await Promise.all(Array.from({ length: Math.min(concurrency, batch.length) }, worker));
      }
      const result = {
        status: backedOff ? "backoff" : aborted ? "aborted" : complete ? "complete" : "partial",
        ...stats,
        elapsed_ms: Math.round(clock() - started),
      };
      console.info(JSON.stringify({ event: "recommendations_warm", ...result }));
      return Response.json(result);
    } catch (error) {
      console.error("recommendations warm failed", safeError(error));
      return Response.json({ status: "error" }, { status: 500 });
    }
  };
}

async function fetchTargets(db: any, limit: number): Promise<Target[]> {
  const result = await db.rpc("recommendation_warm_targets", {
    p_limit: limit,
    p_active_days: WARM_ACTIVE_DAYS,
  });
  if (result.error) throw new Error(`warm targets: ${result.error.message ?? "query failed"}`);
  return ((result.data ?? []) as Target[]).filter((row) =>
    typeof row?.user_id === "string" && typeof row?.recent_only === "boolean"
  );
}

/** Postgres statement timeout (SQLSTATE 57014) as surfaced through PostgREST. */
function isDatabaseTimeout(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /statement timeout|57014/i.test(message);
}

function targetKey(target: Target): string {
  return `${target.user_id}:${target.recent_only}`;
}

function sameSecret(actual: string, expected: string): boolean {
  const a = new TextEncoder().encode(actual);
  const b = new TextEncoder().encode(expected);
  let difference = a.length ^ b.length;
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}
