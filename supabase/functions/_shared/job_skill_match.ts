import { previewBatchResponse } from "./skill_previews.ts";
import { canonicalizeProfile, compareSkills } from "./recommendation.ts";
import { ProAccessUnavailable, verifyPro } from "./pro_access.ts";

const json = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store" },
  });

export async function skillMatchResponse(
  request: Request,
  userId: string | undefined,
  admin: any,
  checkPro: (id: string) => Promise<boolean> = verifyPro,
): Promise<Response> {
  if (request.method === "POST") {
    return previewBatchResponse(request, userId, admin);
  }
  if (request.method !== "GET") {
    return json({ code: "method_not_allowed" }, 405);
  }
  if (!userId) return json({ code: "unauthorized" }, 401);
  const params = new URL(request.url).searchParams;
  const jobId = params.get("job_id");
  const preview = params.get("preview") === "true";
  if (
    !jobId?.trim() || jobId.length > 512 ||
    [...params.keys()].some((key) => key !== "job_id" && key !== "preview") ||
    params.getAll("job_id").length !== 1 ||
    params.getAll("preview").length > 1 ||
    (params.has("preview") && !preview)
  ) {
    return json({ code: "invalid_request" }, 400);
  }
  try {
    if (!preview && !await checkPro(userId)) {
      return json({ code: "pro_required" }, 403);
    }
  } catch (error) {
    return json({
      code: "subscription_unavailable",
      upstream_status: error instanceof ProAccessUnavailable
        ? error.upstreamStatus
        : undefined,
    }, 503);
  }
  try {
    const [profile, feature, config, job] = await Promise.all([
      admin.from("career_profiles").select(
        "current_title,experience_range,current_city,core_skills,target_roles,preferred_cities,preferred_industries,preferred_work_mode,job_search",
      ).eq("user_id", userId).maybeSingle(),
      admin.from("job_features").select(
        "job_id,role_ids,skill_ids,industry_ids,city_ids,min_experience_years,seniority,inferred_work_mode",
      ).eq("job_id", jobId).maybeSingle(),
      admin.from("recommendation_config").select("taxonomy_version").eq(
        "id",
        "default",
      ).single(),
      admin.from("jobs").select("id").eq("id", jobId).maybeSingle(),
    ]);
    if ([profile, feature, config, job].some((result) => result.error)) {
      throw new Error();
    }
    if (!job.data) return json({ code: "job_not_found" }, 404);
    if (!profile.data) return json({ code: "profile_required" }, 409);
    if (!feature.data) {
      return json(
        preview
          ? { skill_preview: { matched_skill: null, has_skill_data: false, matched: 0, total: 0 } }
          : { skill_match: null },
      );
    }
    const taxonomy = await admin.from("recommendation_taxonomy").select(
      "kind,id,label_zh,label_en,aliases",
    ).eq("taxonomy_version", config.data.taxonomy_version);
    if (taxonomy.error) throw new Error();
    const match = compareSkills(
      canonicalizeProfile(profile.data, taxonomy.data),
      feature.data,
      taxonomy.data,
    );
    // Free summaries expose counts and one label, never the complete skill lists.
    return json(
      preview
        ? {
          skill_preview: {
            matched_skill: match?.matched_skills[0] ?? null,
            has_skill_data: match !== null,
            matched: match?.matched ?? 0,
            total: match?.total ?? 0,
          },
        }
        : { skill_match: match },
    );
  } catch {
    return json({ code: "skill_match_unavailable" }, 503);
  }
}
