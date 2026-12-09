import { verifyPro } from "./pro_access.ts";
import { sha256Hex } from "./recommendation.ts";
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
export async function notificationSettings(
  request: Request,
  userId: string | undefined,
  db: any,
  pro = verifyPro,
) {
  if (!userId) return json({ code: "unauthorized" }, 401);
  try {
    const url = new URL(request.url);
    if (
      [...url.searchParams.keys()].some((k) => k !== "receipt") ||
      url.searchParams.getAll("receipt").length > 1
    ) return json({ code: "invalid_request" }, 400);
    if (request.method === "GET") {
      const receipt = url.searchParams.get("receipt");
      if (receipt) {
        if (!uuid.test(receipt)) return json({ code: "invalid_request" }, 400);
        const run = await db.from("notification_runs").select("job_id").eq(
          "id",
          receipt,
        ).eq("user_id", userId).eq("kind", "pro").maybeSingle();
        if (run.error) throw run.error;
        if (!run.data?.job_id) return json({ code: "not_found" }, 404);
        const job = await db.from("jobs").select("id,first_seen_at,job_type,payload").eq(
          "id",
          run.data.job_id,
        ).eq("status", "active").maybeSingle();
        if (job.error) throw job.error;
        if (!job.data) return json({ code: "job_unavailable" }, 404);
        const preference = await db.from("user_job_preferences").select("state")
          .eq("user_id", userId).eq("job_id", job.data.id).maybeSingle();
        if (preference.error) throw preference.error;
        return json({
          job: job.data,
          preference_state: preference.data?.state ?? null,
        });
      }
      const result = await db.from("notification_preferences").select(
        "daily_enabled,pro_enabled,company_enabled",
      ).eq("user_id", userId).maybeSingle();
      if (result.error) throw result.error;
      return json(result.data ?? { daily_enabled: true, pro_enabled: null, company_enabled: null });
    }
    if (request.method !== "POST") {
      return json({ code: "method_not_allowed" }, 405);
    }
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return json({ code: "invalid_request" }, 400);
    }
    if (body.action === "device") {
      if (
        Object.keys(body).some((k) =>
          ![
            "action",
            "id",
            "secret",
            "revision",
            "token",
            "platform",
            "enabled",
          ].includes(k)
        ) || !uuid.test(body.id ?? "") || typeof body.secret !== "string" ||
        body.secret.length < 32 || body.secret.length > 128 ||
        !Number.isSafeInteger(body.revision) || body.revision < 1 ||
        !["ios", "android"].includes(body.platform) ||
        typeof body.enabled !== "boolean" ||
        (body.enabled &&
          (typeof body.token !== "string" || body.token.length < 20 ||
            body.token.length > 4096))
      ) return json({ code: "invalid_request" }, 400);
      const result = await db.rpc("bind_notification_device", {
        p_id: body.id,
        p_user: body.enabled ? userId : null,
        p_secret: await sha256Hex(body.secret),
        p_revision: body.revision,
        p_token: body.enabled ? body.token : null,
        p_platform: body.platform,
        p_enabled: body.enabled,
      });
      if (result.error) throw result.error;
      return json({ updated: result.data });
    }
    if (
      Object.keys(body).some((k) =>
        !["daily_enabled", "pro_enabled", "company_enabled"].includes(k)
      ) || !Object.keys(body).length || Object.values(body).some((v) =>
        typeof v !== "boolean"
      )
    ) return json({ code: "invalid_request" }, 400);
    if (body.pro_enabled === true || body.company_enabled === true) {
      try {
        if (!await pro(userId)) return json({ code: "pro_required" }, 403);
      } catch {
        return json({ code: "subscription_unavailable" }, 503);
      }
    }
    const result = await db.from("notification_preferences").upsert({
      user_id: userId,
      ...body,
      updated_at: new Date().toISOString(),
    }, { onConflict: "user_id", defaultToNull: false }).select(
      "daily_enabled,pro_enabled,company_enabled",
    ).single();
    if (result.error) throw result.error;
    return json(result.data);
  } catch (error) {
    return json({
      code: error instanceof SyntaxError
        ? "invalid_request"
        : "notification_unavailable",
    }, error instanceof SyntaxError ? 400 : 503);
  }
}
