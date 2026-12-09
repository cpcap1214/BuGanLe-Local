import {
  canonicalizeProfile,
  compareSkills,
  type SkillMatch,
} from "./recommendation.ts";

export function skillPreview(match: SkillMatch | null) {
  return {
    matched_skill: match?.matched_skills[0] ?? null,
    has_skill_data: match !== null,
  };
}

/** One profile/taxonomy/features read per visible page, not one request per job. */
export async function loadSkillPreviews(
  admin: any,
  userId: string,
  ids: string[],
) {
  if (!ids.length) return {};
  const [profile, config, features] = await Promise.all([
    admin.from("career_profiles").select(
      "core_skills,target_roles,preferred_cities,preferred_industries,preferred_work_mode,experience_range,current_title,current_city,job_search",
    ).eq("user_id", userId).maybeSingle(),
    admin.from("recommendation_config").select("taxonomy_version").eq(
      "id",
      "default",
    ).single(),
    admin.from("job_features").select("job_id,skill_ids").in("job_id", ids),
  ]);
  if ([profile, config, features].some((r) => r.error)) {
    throw new Error("preview unavailable");
  }
  if (!profile.data) {
    return Object.fromEntries(ids.map((id) => [id, skillPreview(null)]));
  }
  const taxonomy = await admin.from("recommendation_taxonomy").select(
    "kind,id,label_zh,label_en,aliases",
  ).eq("taxonomy_version", config.data.taxonomy_version);
  if (taxonomy.error) throw new Error("preview unavailable");
  const canonical = canonicalizeProfile(profile.data, taxonomy.data);
  const byId = new Map<string, any>(
    features.data.map((row: any) => [row.job_id, row]),
  );
  return Object.fromEntries(
    ids.map((id) => [
      id,
      skillPreview(
        byId.has(id)
          ? compareSkills(canonical, byId.get(id), taxonomy.data)
          : null,
      ),
    ]),
  );
}

export async function previewBatchResponse(
  request: Request,
  userId: string | undefined,
  admin: any,
) {
  const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!userId) return json({ code: "unauthorized" }, 401);
  let ids: string[];
  try {
    const body = await request.json();
    if (
      !body || typeof body !== "object" || Object.keys(body).some((k) =>
        k !== "job_ids"
      ) ||
      !Array.isArray(body.job_ids) || !body.job_ids.length ||
      body.job_ids.length > 30 ||
      body.job_ids.some((id: unknown) =>
        typeof id !== "string" || !id.trim() || id.length > 512
      )
    ) {
      return json({ code: "invalid_request" }, 400);
    }
    ids = [...new Set<string>(body.job_ids)];
  } catch {
    return json({ code: "invalid_request" }, 400);
  }
  try {
    return json({ previews: await loadSkillPreviews(admin, userId, ids) });
  } catch {
    return json({ code: "skill_match_unavailable" }, 503);
  }
}
