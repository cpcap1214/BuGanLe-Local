import { companyMessage, companySendWindow, snapshotStillEligible, type CompanyItem } from "./company_digest.ts";
import {
  canonicalizeProfile,
  feedbackAdjustment,
  scoreCandidate,
  type TaxonomyRow,
} from "./recommendation.ts";
import { assessSearchFit, employmentKind } from "./job_search.ts";
import { verifyPro } from "./pro_access.ts";
import {
  type Digest,
  googleAccessToken,
  notificationMessage,
} from "./daily_push.ts";
export function taiwanDay(now: Date) {
  const local = new Date(now.getTime() + 8 * 3600000);
  return {
    date: local.toISOString().slice(0, 10),
    hour: local.getUTCHours(),
    start: new Date(
      Date.parse(local.toISOString().slice(0, 10) + "T00:00:00+08:00"),
    ).toISOString(),
  };
}
export function pickPersonalJob(
  profileRow: any,
  taxonomy: TaxonomyRow[],
  jobs: any[],
  features: any[],
  preferences: any[],
  previous: string[],
  now: Date,
  minimum = .6,
) {
  const profile = canonicalizeProfile(profileRow, taxonomy);
  if (!profile.roleIds.length) return null;
  const day = taiwanDay(now);
  const fm = new Map(features.map((f) => [f.job_id, f]));
  const jm = new Map(jobs.map((j) => [j.id, j]));
  const references = preferences.filter((p) =>
    fm.has(p.job_id) && jm.has(p.job_id)
  );
  const saved = references.filter((p) => p.state === "saved").map((p) => ({
    feature: fm.get(p.job_id),
    companyId: jm.get(p.job_id).company_id,
  }));
  const hidden = references.filter((p) => p.state === "hidden" && p.reason_code)
    .map((p) => ({
      feature: fm.get(p.job_id),
      companyId: jm.get(p.job_id).company_id,
      reason: p.reason_code,
    }));
  const excluded = new Set([...previous, ...preferences.map((p) => p.job_id)]);
  const scored = jobs.flatMap((job) => {
    const feature = fm.get(job.id);
    if (
      job.status !== "active" || !feature ||
      !["ready", "partial"].includes(feature.status) || excluded.has(job.id) ||
      Date.parse(job.first_seen_at) < Date.parse(day.start) ||
      Date.parse(job.first_seen_at) > now.getTime() ||
      !profile.roleIds.some((id) => feature.role_ids.includes(id))
    ) return [];
    const fit = assessSearchFit(profile, feature, { ...job.payload, job_type: job.job_type }, now);
    if (!fit.eligible) return [];
    const score = scoreCandidate({
      semanticSimilarity: null,
      profile,
      feature,
      postedAt: job.posted_at,
      firstSeenAt: job.first_seen_at,
      now,
      feedbackAdjustment: feedbackAdjustment(
        job.company_id,
        feature,
        saved,
        hidden,
      ),
    }).score + fit.adjustment;
    return score >= minimum ? [{ job, score }] : [];
  });
  scored.sort((a, b) =>
    b.score - a.score ||
    Date.parse(b.job.first_seen_at) - Date.parse(a.job.first_seen_at) ||
    a.job.id.localeCompare(b.job.id)
  );
  return scored[0]?.job ?? null;
}
function checked(result: any) {
  if (result.error) throw new Error("database");
  return result.data;
}
async function all(query: () => any) {
  const rows: any[] = [];
  for (let offset = 0;; offset += 500) {
    const page = checked(await query().range(offset, offset + 499));
    rows.push(...page);
    if (page.length < 500) return rows;
  }
}
export function createPersonalPushHandler(
  db: any,
  env: (key: string) => string | undefined,
  fetcher: typeof fetch = fetch,
  pro = verifyPro,
  clock = () => new Date(),
) {
  return async (request: Request) => {
    if (request.method !== "POST") return new Response(null, { status: 405 });
    if (
      !env("DAILY_PUSH_SECRET") ||
      request.headers.get("authorization") !==
        `Bearer ${env("DAILY_PUSH_SECRET")}`
    ) return new Response(null, { status: 401 });
    let body: any;
    try {
      body = await request.json();
      if (
        !body || typeof body !== "object" || Array.isArray(body) ||
        Object.keys(body).some((k) => !["kind", "dry_run"].includes(k)) ||
        !["daily", "pro", "company"].includes(body.kind) ||
        (body.dry_run !== undefined && typeof body.dry_run !== "boolean")
      ) throw Error();
    } catch {
      return Response.json({ code: "invalid_request" }, { status: 400 });
    }
    const actualNow = clock(), kind = body.kind;
    // Dry runs may inspect today's scheduled selection before the send window.
    // They never claim or send and cannot override the production clock.
    const now = body.dry_run
      ? new Date(
        `${taiwanDay(actualNow).date}T${
          kind === "company" ? "09" : kind === "pro" ? "09" : "08"
        }:${kind === "company" ? "30" : "00"}:00+08:00`,
      )
      : actualNow;
    const day = taiwanDay(now);
    if (
      !body.dry_run && (kind === "company" ? !companySendWindow(now) : (day.hour < (kind === "pro" ? 9 : 8) || day.hour >= 12))
    ) {
      return Response.json({ status: "outside_window" });
    }
    try {
      const config = checked(
        await db.from("notification_config").select("*").eq("id", true)
          .single(),
      );
      if (!body.dry_run && !config[`${kind}_enabled`]) {
        return Response.json({ status: "disabled" });
      }
      const digest: Digest = checked(
        await db.rpc("daily_job_digest", {
          p_claim: false,
          p_now: now.toISOString(),
        }),
      );
      if (digest.status !== "ready") {
        return Response.json({ status: digest.status });
      }
      const jobs = kind === "pro"
        ? await all(() =>
          db.from("jobs").select(
            "id,company_id,company_name,status,posted_at,first_seen_at,job_type,payload",
          ).eq("status", "active").gte("first_seen_at", day.start).lte(
            "first_seen_at",
            now.toISOString(),
          ).order("id")
        )
        : [];
      const taxonomyVersion = kind === "pro"
        ? checked(
          await db.from("recommendation_config").select("taxonomy_version").eq(
            "id",
            "default",
          ).single(),
        ).taxonomy_version
        : null;
      const taxonomy = kind === "pro"
        ? await all(() =>
          db.from("recommendation_taxonomy").select(
            "kind,id,label_zh,label_en,aliases",
          ).eq("taxonomy_version", taxonomyVersion).order("id")
        )
        : [];
      const features: any[] = [];
      for (let i = 0; i < jobs.length; i += 200) {
        features.push(
          ...checked(
            await db.from("job_features").select(
              "job_id,role_ids,skill_ids,industry_ids,city_ids,min_experience_years,seniority,inferred_work_mode,status",
            ).eq("taxonomy_version", taxonomyVersion).in(
              "job_id",
              jobs.slice(i, i + 200).map((j) => j.id),
            ),
          ),
        );
      }
      let runs: any[];
      if (body.dry_run) {
        const devices = await all(() =>
          db.from("notification_devices").select("user_id").eq("enabled", true)
            .not("user_id", "is", null).order("id")
        );
        runs = [...new Set(devices.map((d) => d.user_id))].slice(0, kind === "company" ? undefined : 20).map(
          (user_id) => ({ user_id }),
        );
      } else {runs = checked(
          await db.rpc("claim_notification_runs", {
            p_kind: kind,
            p_date: day.date,
            p_limit: 20,
          }),
        );}
      let accessToken: string | undefined;
      const account = JSON.parse(env("FIREBASE_SERVICE_ACCOUNT") || "{}");
      const counts = { selected: 0, sent: 0, failed: 0, skipped: 0, retry: 0, unknown: 0 };
      async function finish(run: any, outcome: string, retry = false) {
        if (body.dry_run) return;
        checked(
          await db.from("notification_runs").update({
            status: retry ? "pending" : "done",
            outcome,
            next_attempt_at: new Date(now.getTime() + 5 * 60000).toISOString(),
            updated_at: clock().toISOString(),
          }).eq("id", run.id).eq("lease_id", run.lease_id),
        );
      }
      // Bound concurrency and retain account leases across invocation interruption.
      async function process(run: any) {
        try {
          let prefs = checked(
            await db.from("notification_preferences").select(
              "daily_enabled,pro_enabled,company_enabled",
            ).eq("user_id", run.user_id).maybeSingle(),
          );
          if ((kind === "company" ? prefs?.company_enabled !== true : (prefs?.[`${kind}_enabled`] ?? true) === false)) {
            counts.skipped++;
            await finish(run, "disabled");
            return;
          }
          if (kind !== "daily" && !await pro(run.user_id)) {
            counts.skipped++;
            await finish(run, "not_pro", true);
            return;
          }
          let companyItems: CompanyItem[] = [];
          if (kind === "company") {
            const current = checked(await db.rpc("company_digest_items", {p_user: run.user_id, p_batch: digest.batch_id}));
            companyItems = run.company_snapshot ?? current;
            if (!snapshotStillEligible(companyItems, current)) {
              counts.skipped++;
              await finish(run, "no_company_updates");
              return;
            }
            if (!body.dry_run && !run.company_snapshot) {
              const updated = checked(await db.from("notification_runs").update({company_snapshot: companyItems})
                .eq("id", run.id).eq("lease_id", run.lease_id).select("id"));
              if (!updated.length) return;
            }
          }
          let job: any = null;
          if (kind === "pro") {
            if (run.job_id) {
              job = checked(
                await db.from("jobs").select("id,company_name,status,job_type,payload")
                  .eq("id", run.job_id).eq("status", "active").maybeSingle(),
              );
            } else {
              const profile = checked(
                await db.from("career_profiles").select("*").eq(
                  "user_id",
                  run.user_id,
                ).maybeSingle(),
              );
              const preferences = await all(() =>
                db.from("user_job_preferences").select(
                  "job_id,state,reason_code",
                ).eq("user_id", run.user_id).order("job_id")
              );
              const previous = await all(() =>
                db.from("notification_runs").select("job_id").eq(
                  "user_id",
                  run.user_id,
                ).not("job_id", "is", null).order("id")
              );
              const refIds = preferences.map((p) => p.job_id).filter((id) =>
                !jobs.some((j) => j.id === id)
              );
              const refJobs: any[] = [], refFeatures: any[] = [];
              for (let i = 0; i < refIds.length; i += 200) {
                const ids = refIds.slice(i, i + 200);
                refJobs.push(
                  ...checked(
                    await db.from("jobs").select(
                      "id,company_id,status,posted_at,first_seen_at,job_type,payload",
                    ).in("id", ids),
                  ),
                );
                refFeatures.push(
                  ...checked(
                    await db.from("job_features").select(
                      "job_id,role_ids,skill_ids,industry_ids,city_ids,min_experience_years,seniority,inferred_work_mode,status",
                    ).in("job_id", ids),
                  ),
                );
              }
              job = profile
                ? pickPersonalJob(
                  profile,
                  taxonomy,
                  [...jobs, ...refJobs],
                  [...features, ...refFeatures],
                  preferences,
                  previous.map((p) => p.job_id),
                  now,
                  config.minimum_score,
                )
                : null;
            }
            // Revalidate persisted retry selections against current preferences.
            if (job) {
              const latestProfile = checked(await db.from("career_profiles").select("job_search").eq("user_id", run.user_id).maybeSingle());
              const wanted = latestProfile?.job_search?.job_types ?? [];
              const type = employmentKind({ job_type: job.job_type });
              if (wanted.length && !wanted.includes(type ?? "unknown")) job = null;
            }
            if (!job) {
              counts.skipped++;
              await finish(run, "no_match", !run.job_id);
              return;
            }
            if (!body.dry_run && !run.job_id) {
              const updated = checked(
                await db.from("notification_runs").update({ job_id: job.id })
                  .eq("id", run.id).eq("lease_id", run.lease_id).select("id"),
              );
              if (!updated.length) return;
            }
          }
          counts.selected++;
          if (body.dry_run) return;
          const devices = checked(
            await db.from("notification_devices").select("*").eq(
              "user_id",
              run.user_id,
            ).eq("enabled", true).gt(
              "updated_at",
              new Date(now.getTime() - 60 * 86400000).toISOString(),
            ),
          );
          let retry = false;
          for (const device of devices) {
            if (!device.token) continue;
            const owned = checked(
              await db.from("notification_runs").update({
                next_attempt_at: new Date(clock().getTime() + 180000)
                  .toISOString(),
              }).eq("id", run.id).eq("lease_id", run.lease_id).select("id"),
            );
            if (!owned.length) return;
            if (
              taiwanDay(clock()).date !== day.date ||
              taiwanDay(clock()).hour >= 12
            ) {
              retry = true;
              break;
            }
            // Recheck immediately before reserving each device send.
            prefs = checked(
              await db.from("notification_preferences").select(
                "daily_enabled,pro_enabled,company_enabled",
              ).eq("user_id", run.user_id).maybeSingle(),
            );
            if (kind === "company" ? prefs?.company_enabled !== true : prefs?.[`${kind}_enabled`] === false) break;
            if (kind === "company") {
              if (!await pro(run.user_id)) { retry = true; break; }
              const current = checked(await db.rpc("company_digest_items", {p_user: run.user_id, p_batch: digest.batch_id}));
              if (!snapshotStillEligible(companyItems, current)) break;
            }
            if (kind === "pro") {
              if (!await pro(run.user_id)) {
                retry = true;
                break;
              }
              const current = checked(
                await db.from("jobs").select("id,job_type").eq("id", job.id).eq(
                  "status",
                  "active",
                ).maybeSingle(),
              );
              const excluded = checked(
                await db.from("user_job_preferences").select("state").eq(
                  "job_id",
                  job.id,
                ).eq("user_id", run.user_id).maybeSingle(),
              );
              if (!current || excluded) break;
              const currentProfile = checked(await db.from("career_profiles").select("job_search").eq("user_id", run.user_id).maybeSingle());
              const currentTypes = currentProfile?.job_search?.job_types ?? [];
              if (currentTypes.length && !currentTypes.includes(employmentKind({ job_type: current.job_type }) ?? "unknown")) break;
            }
            const binding = checked(
              await db.from("notification_devices").select("id").eq(
                "id",
                device.id,
              ).eq("user_id", run.user_id).eq("revision", device.revision).eq(
                "enabled",
                true,
              ).maybeSingle(),
            );
            if (!binding) continue;
            if (!accessToken) {
              accessToken = await googleAccessToken(account, fetcher);
            }
            const reserved = await db.from("notification_deliveries").insert({
              run_id: run.id,
              device_id: device.id,
              status: "sending",
            });
            if (reserved.error) {
              if (reserved.error.code === "23505") continue;
              throw Error("database");
            }
            const base = notificationMessage(digest);
            const { topic: _, ...message } = base;
            if (kind === "pro") {
              message.notification = {
                title: "今日專屬職缺 · Pro",
                body: `${job.company_name}｜${job.payload.title}`,
              };
              (message as any).data = {
                type: "personal_job",
                receipt_id: run.id,
              };
              message.android.notification.tag = `personal-job-${day.date}`;
              message.apns.headers["apns-collapse-id"] =
                `personal-job-${day.date}`;
            }
            if (kind === "company") {
              message.notification = companyMessage(companyItems);
              (message as any).data = {type: "company_digest", receipt_id: run.id};
              message.android.notification.tag = `company-digest-${day.date}`;
              message.apns.headers["apns-collapse-id"] = `company-digest-${day.date}`;
            }
            try {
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
                  body: JSON.stringify({
                    message: { ...message, token: device.token },
                  }),
                  signal: AbortSignal.timeout(15000),
                },
              );
              const result = await response.json();
              if (response.ok && typeof result.name === "string") {
                checked(
                  await db.from("notification_deliveries").update({
                    status: "sent",
                    message_id: result.name,
                  }).eq("run_id", run.id).eq("device_id", device.id),
                );
                counts.sent++;
              } else if (!response.ok) {
                counts.failed++;
                const invalid = result.error?.details?.some((d: any) =>
                  d.errorCode === "UNREGISTERED"
                );
                if (invalid) {
                  checked(
                    await db.from("notification_devices").update({
                      enabled: false,
                      token: null,
                    }).eq("id", device.id).eq("revision", device.revision),
                  );
                }
                if (response.status === 429 || response.status >= 500) {
                  checked(
                    await db.from("notification_deliveries").delete().eq(
                      "run_id",
                      run.id,
                    ).eq("device_id", device.id),
                  );
                  retry = true;
                } else {checked(
                    await db.from("notification_deliveries").update({
                      status: "failed",
                    }).eq("run_id", run.id).eq("device_id", device.id),
                  );}
              } else throw Error("unknown_result");
            } catch {
              counts.unknown++;
              await db.from("notification_deliveries").update({
                status: "unknown",
              }).eq("run_id", run.id).eq("device_id", device.id);
            }
          }
          if (retry) counts.retry++;
          await finish(run, retry ? "retry" : "processed", retry);
        } catch {
          counts.retry++;
          await finish(run, "transient_error", true);
        }
      }
      for (let i = 0; i < runs.length; i += 4) {
        await Promise.all(runs.slice(i, i + 4).map(process));
      }
      return Response.json({
        status: body.dry_run ? "dry_run" : "processed",
        date: day.date,
        as_of: now.toISOString(),
        kind,
        accounts: runs.length,
        ...counts,
      });
    } catch {
      console.error("Notification worker failed");
      return Response.json({ code: "notification_unavailable" }, {
        status: 503,
      });
    }
  };
}
