import { verifyPro } from "./pro_access.ts";
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function checked(result: any) { if (result.error) throw Error("database"); return result.data; }
export async function companyFollows(request: Request, userId: string | undefined, db: any, pro = verifyPro) {
  if (!userId) return json({ code: "unauthorized" }, 401);
  try {
    const url = new URL(request.url);
    if ([...url.searchParams.keys()].some(k => !["after", "receipt", "offset"].includes(k)) ||
      [...url.searchParams.keys()].some(k => url.searchParams.getAll(k).length !== 1)) return json({ code: "invalid_request" }, 400);
    if (request.method === "GET") {
      const receipt = url.searchParams.get("receipt");
      if (receipt) {
        const rawOffset = url.searchParams.get("offset") ?? "0";
        if (!uuid.test(receipt) || url.searchParams.has("after") || !/^\d{1,8}$/.test(rawOffset)) return json({ code: "invalid_request" }, 400);
        const offset = Number(rawOffset);
        const run = checked(await db.from("notification_runs").select("company_snapshot,digest_date").eq("id", receipt).eq("user_id", userId).eq("kind", "company").maybeSingle());
        if (!run?.company_snapshot) return json({ code: "not_found" }, 404);
        const snapshot = run.company_snapshot as any[];
        const page = snapshot.slice(offset, offset + 50);
        const jobs = page.length ? checked(await db.from("jobs").select("id,status,first_seen_at,job_type,payload").in("id", page.map(j => j.job_id))) : [];
        const prefs = page.length ? checked(await db.from("user_job_preferences").select("job_id,state").eq("user_id", userId).in("job_id", page.map(j => j.job_id))) : [];
        return json({ date: run.digest_date, total: snapshot.length, items: page.map(item => ({
          ...item, job: jobs.find((j: any) => j.id === item.job_id && j.status === "active") ?? null,
          preference_state: prefs.find((p: any) => p.job_id === item.job_id)?.state ?? null,
        })), next_offset: offset + page.length < snapshot.length ? offset + page.length : null });
      }
      if (url.searchParams.has("offset")) return json({ code: "invalid_request" }, 400);
      const after = url.searchParams.get("after");
      if (after !== null && (after.length === 0 || after.length > 200)) return json({ code: "invalid_request" }, 400);
      let query = db.from("company_follows").select("company_id,followed_at").eq("user_id", userId).order("company_id").limit(101);
      if (after) query = query.gt("company_id", after);
      const rows = checked(await query);
      return json({ items: rows.slice(0, 100), next_cursor: rows.length > 100 ? rows[99].company_id : null });
    }
    if (request.method !== "POST") return json({ code: "method_not_allowed" }, 405);
    if (url.search) return json({ code: "invalid_request" }, 400);
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some(k => !["company_id", "following"].includes(k)) ||
      typeof body.company_id !== "string" || !body.company_id.length || body.company_id.length > 200 || typeof body.following !== "boolean") return json({ code: "invalid_request" }, 400);
    if (body.following) {
      try { if (!await pro(userId)) return json({ code: "pro_required" }, 403); }
      catch { return json({ code: "subscription_unavailable" }, 503); }
    }
    const result = await db.rpc("set_company_follow", { p_user: userId, p_company: body.company_id, p_follow: body.following });
    if (result.error?.code === "22023") return json({ code: "unknown_company" }, 404);
    return json(checked(result));
  } catch (error) { return json({ code: error instanceof SyntaxError ? "invalid_request" : "company_follow_unavailable" }, error instanceof SyntaxError ? 400 : 503); }
}
