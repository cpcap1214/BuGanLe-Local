import { assessSearchFit } from "./job_search.ts";
import {
  resumeMatchBoost,
  ResumeSignals,
  resumeSignals,
} from "./resume_recommendation.ts";
import {
  CachedResultRow,
  CachedSelection,
  parseCachedSelection,
  recommendationInputKey,
} from "./recommendation_cache.ts";
import {
  CanonicalProfile,
  canonicalizeProfile,
  feedbackAdjustment,
  JobFeatureRow,
  scoreCandidate,
  selectRecommendations,
  sha256Hex,
  TaxonomyRow,
} from "./recommendation.ts";

// Shared by jobs-feed (on request) and recommendations-warm (nightly), so a
// precomputed selection is exactly what the feed would compute and the cache
// key is identical in both.

export interface RecommendationConfigRow {
  enabled: boolean;
  algorithm_version: string;
  taxonomy_version: string;
  embedding_model: string;
  embedding_dimensions: number;
  resume_content_boost_enabled?: boolean;
  result_cache_enabled?: boolean;
}

export interface JobRow {
  id: string;
  company_id: string;
  company_name: string;
  posted_at: string | null;
  first_seen_at: string;
  payload: Record<string, unknown>;
  job_type: string;
}

export interface PreferenceRow {
  job_id: string;
  state: "saved" | "hidden";
  reason_code: string | null;
}

export interface Selected {
  job: JobRow;
  feature: JobFeatureRow;
  jobId: string;
  companyId: string;
  score: number;
  parts: Record<string, number>;
}

export interface CacheState {
  dataVersion: string;
  row: CachedResultRow | null;
}

export type Measure = <T>(name: string, work: () => PromiseLike<T>) => Promise<T>;

export const unmeasured: Measure = (_name, work) => Promise.resolve(work());

export interface RecommendationContext {
  taxonomy: TaxonomyRow[];
  profile: CanonicalProfile;
  resume: ResumeSignals | null;
  preferences: PreferenceRow[];
  preferenceByJob: Map<string, PreferenceRow>;
  now: Date;
  cacheEnabled: boolean;
  cacheState: CacheState | null;
  inputKey: string | null;
  /** The stored selection when its key matches every current input. */
  cachedItems: CachedSelection[] | null;
}

/** Loads every ranking input once. Returns null when the user has no profile. */
export async function loadRecommendationContext(
  admin: any,
  userId: string,
  config: RecommendationConfigRow,
  recentOnly: boolean,
  measure: Measure = unmeasured,
): Promise<RecommendationContext | null> {
  const cacheEnabled = config.result_cache_enabled === true;
  const [profileResult, taxonomyResult, preferencesResult, resumeResult, cacheState] = await Promise.all([
    admin.from("career_profiles").select(
      "current_title,experience_range,current_city,core_skills,target_roles,preferred_cities,preferred_industries,preferred_work_mode,job_search",
    ).eq("user_id", userId).maybeSingle(),
    admin.from("recommendation_taxonomy").select(
      "kind,id,label_zh,label_en,aliases",
    ).eq("taxonomy_version", config.taxonomy_version),
    admin.from("user_job_preferences").select("job_id,state,reason_code")
      .eq("user_id", userId),
    loadResumeContent(admin, userId, config.resume_content_boost_enabled === true),
    cacheEnabled ? measure("cache_read_ms", () => loadCacheState(admin, userId, recentOnly)) : null,
  ]);
  throwIfError(profileResult.error, "profile");
  throwIfError(taxonomyResult.error, "taxonomy");
  throwIfError(preferencesResult.error, "preferences");
  if (!profileResult.data) return null;

  const taxonomy = taxonomyResult.data as TaxonomyRow[];
  const profile = canonicalizeProfile(profileResult.data, taxonomy);
  const resume = resumeResult == null ? null : resumeSignals(resumeResult, taxonomy);
  const preferences = (preferencesResult.data ?? []) as PreferenceRow[];
  const preferenceByJob = new Map(preferences.map((row) => [row.job_id, row]));
  const now = new Date();
  const inputKey = cacheState
    ? await recommendationInputKey({
      algorithmVersion: config.algorithm_version,
      taxonomyVersion: config.taxonomy_version,
      embeddingModel: config.embedding_model,
      embeddingDimensions: config.embedding_dimensions,
      recentOnly,
      dataVersion: cacheState.dataVersion,
      now,
      profile,
      preferences,
      resume,
    })
    : null;
  const cachedItems = cacheState?.row && cacheState.row.input_key === inputKey
    ? parseCachedSelection(cacheState.row.items)
    : null;
  return {
    taxonomy, profile, resume, preferences, preferenceByJob, now,
    cacheEnabled, cacheState, inputKey, cachedItems,
  };
}

/** Rehydrates a cached selection by reading only the selected jobs. */
export async function loadCachedSelected(
  admin: any,
  cachedItems: CachedSelection[],
  measure: Measure = unmeasured,
): Promise<{ selected: Selected[]; payloadBytes: number }> {
  const ids = cachedItems.map((item) => item.job_id);
  if (!ids.length) return { selected: [], payloadBytes: 0 };
  const [jobsResult, featuresResult] = await Promise.all([
    measure<any>("jobs_ms", () => admin.from("jobs").select(FULL_JOB_COLUMNS).in("id", ids)),
    measure<any>("features_ms", () => admin.from("job_features").select(
      "job_id,role_ids,skill_ids,industry_ids,city_ids,min_experience_years,seniority,inferred_work_mode",
    ).in("job_id", ids)),
  ]);
  throwIfError(jobsResult.error, "jobs");
  throwIfError(featuresResult.error, "job features");
  const jobs = new Map((jobsResult.data as JobRow[]).map((row) => [row.id, row]));
  const features = new Map(
    (featuresResult.data as JobFeatureRow[]).map((row) => [row.job_id, row]),
  );
  const selected = cachedItems.flatMap((item) => {
    const job = jobs.get(item.job_id);
    const feature = features.get(item.job_id);
    return job && feature
      ? [{ job, feature, jobId: item.job_id, companyId: item.company_id, score: item.score, parts: item.parts }]
      : [];
  });
  return { selected, payloadBytes: JSON.stringify(jobsResult.data ?? []).length };
}

export type WarmOutcome = "computed" | "fresh" | "no_profile" | "cache_unavailable";

/**
 * Make sure the cache holds the current selection for one user and window.
 * Computes and stores it only when the stored key no longer matches.
 */
export async function ensureCachedSelection(
  admin: any,
  userId: string,
  config: RecommendationConfigRow,
  recentOnly: boolean,
): Promise<WarmOutcome> {
  const context = await loadRecommendationContext(admin, userId, config, recentOnly);
  if (!context) return "no_profile";
  if (!context.cacheState || !context.inputKey) return "cache_unavailable";
  if (context.cachedItems) {
    // Inputs unchanged; mark the row current so the warm queue moves on.
    const touched = await admin.from("recommendation_results")
      .update({ computed_at: new Date().toISOString() })
      .eq("user_id", userId).eq("recent_only", recentOnly);
    if (touched?.error) console.warn("recommendation cache touch failed", touched.error.message);
    return "fresh";
  }
  const computed = await computeSelection(
    admin, userId, config, context.profile, context.resume, context.preferences,
    context.preferenceByJob, recentOnly, context.now, unmeasured, {},
    // The cache stores ids and scores only; never download full payloads here.
    false,
  );
  const saved = await saveCachedSelection(
    admin, userId, recentOnly, context.inputKey, config.algorithm_version,
    computed.candidateCount, computed.selected,
  );
  if (!saved) throw new Error("recommendation cache write failed");
  return "computed";
}

export async function computeSelection(
  admin: any,
  userId: string,
  config: RecommendationConfigRow,
  profile: CanonicalProfile,
  resume: ResumeSignals | null,
  preferences: PreferenceRow[],
  preferenceByJob: Map<string, PreferenceRow>,
  recentOnly: boolean,
  now: Date,
  measure: Measure,
  timings: Record<string, number>,
  /** Replace the slim scoring rows of the selected jobs with full rows. */
  hydrate = true,
): Promise<{ selected: Selected[]; candidateCount: number; referenceCount: number; payloadBytes: number }> {
  const embedding = await measure("embedding_ms", () => loadOrCreateProfileEmbedding(
    admin,
    userId,
    profile.document,
    config,
  ));
  const candidatesResult: any = await measure("candidates_ms", () => admin.rpc(recentOnly ? "recent_recommendation_candidates" : "recommendation_candidates", {
    p_user_id: userId,
    p_query_embedding: embedding,
    p_role_ids: profile.roleIds,
    p_skill_ids: profile.skillIds,
  }));
  throwIfError(candidatesResult.error, "candidates");
  const candidateRows = (candidatesResult.data ?? []) as Array<{
    job_id: string;
    semantic_similarity: number | null;
  }>;
  if (!candidateRows.length) {
    return { selected: [], candidateCount: 0, referenceCount: 0, payloadBytes: 0 };
  }

  const candidateIds = candidateRows.map((row) => row.job_id);
  const referenceIds = [
    ...new Set([
      ...candidateIds,
      ...preferences.map((preference) => preference.job_id),
    ]),
  ];
  const [jobsResult, featuresResult] = await Promise.all([
    measure<any>("jobs_ms", () => loadScoringJobs(admin, referenceIds)),
    measure<any>("features_ms", () => admin.from("job_features").select(
      "job_id,role_ids,skill_ids,industry_ids,city_ids,min_experience_years,seniority,inferred_work_mode",
    ).in("job_id", referenceIds)),
  ]);
  const scoringStarted = performance.now();
  throwIfError(jobsResult.error, "jobs");
  throwIfError(featuresResult.error, "job features");
  const jobs = new Map(
    (jobsResult.data as JobRow[]).map((row) => [row.id, row]),
  );
  const features = new Map(
    (featuresResult.data as JobFeatureRow[]).map((row) => [row.job_id, row]),
  );
  const saved = preferences
    .filter((row) =>
      row.state === "saved" && features.has(row.job_id) && jobs.has(row.job_id)
    )
    .map((row) => ({
      feature: features.get(row.job_id)!,
      companyId: jobs.get(row.job_id)!.company_id,
    }));
  const hidden = preferences
    .filter((row) =>
      row.state === "hidden" && row.reason_code && features.has(row.job_id) &&
      jobs.has(row.job_id)
    )
    .map((row) => ({
      feature: features.get(row.job_id)!,
      companyId: jobs.get(row.job_id)!.company_id,
      reason: row.reason_code as any,
    }));
  const semantic = new Map(
    candidateRows.map((row) => [row.job_id, row.semantic_similarity]),
  );
  const scored = candidateIds.flatMap((jobId) => {
    const job = jobs.get(jobId);
    const feature = features.get(jobId);
    if (!job || !feature || preferenceByJob.get(jobId)?.state === "hidden") {
      return [];
    }
    const searchFit = assessSearchFit(profile, feature, { ...job.payload, job_type: job.job_type }, now);
    if (!searchFit.eligible) return [];
    const adjustment = feedbackAdjustment(
      job.company_id,
      feature,
      saved,
      hidden,
    );
    const result = scoreCandidate({
      semanticSimilarity: semantic.get(jobId) ?? null,
      profile,
      feature,
      postedAt: job.posted_at,
      firstSeenAt: job.first_seen_at,
      now,
      feedbackAdjustment: adjustment,
    });
    const resumeBoost = resumeMatchBoost(resume, feature);
    const parts: Record<string, number> = { ...result.parts, resume: resumeBoost };
    return [{
      value: { job, feature, parts },
      jobId,
      companyId: job.company_id,
      score: Math.max(0, result.score + searchFit.adjustment + resumeBoost),
      freshness: result.parts.freshness,
    }];
  });
  const selected = selectRecommendations(scored, {
    explorationSeed: `${userId}:${now.toISOString().slice(0, 10)}`,
  });
  timings.scoring_ms = Math.round(performance.now() - scoringStarted);
  let payloadBytes = JSON.stringify(jobsResult.data ?? []).length;
  let fullJobs = jobs;
  if (hydrate && !jobsResult.full && selected.length) {
    const fullResult: any = await measure("hydrate_ms", () =>
      admin.from("jobs").select(FULL_JOB_COLUMNS)
        .in("id", selected.map((candidate) => candidate.jobId))
    );
    throwIfError(fullResult.error, "selected jobs");
    fullJobs = new Map((fullResult.data as JobRow[]).map((row) => [row.id, row]));
    payloadBytes += JSON.stringify(fullResult.data ?? []).length;
  }
  return {
    selected: selected.flatMap((candidate) => {
      const job = fullJobs.get(candidate.jobId);
      return job
        ? [{
          job,
          feature: candidate.value.feature,
          jobId: candidate.jobId,
          companyId: candidate.companyId,
          score: candidate.score,
          parts: candidate.value.parts,
        }]
        : [];
    }),
    candidateCount: candidateRows.length,
    referenceCount: referenceIds.length,
    payloadBytes,
  };
}

const FULL_JOB_COLUMNS = "id,company_id,company_name,posted_at,first_seen_at,job_type,payload";

/**
 * Scoring rows with a slim payload (recommendation_scoring_jobs): the full
 * payload of ~225 candidates per computation was the project's largest egress.
 * Falls back to full rows until the migration is applied, so a function deploy
 * ahead of the database keeps working.
 */
async function loadScoringJobs(
  admin: any,
  ids: string[],
): Promise<{ data: JobRow[] | null; error: { message?: string } | null; full: boolean }> {
  const slim = await admin.rpc("recommendation_scoring_jobs", { p_ids: ids });
  if (!slim.error) return { data: slim.data ?? [], error: null, full: false };
  if (slim.error.code !== "PGRST202") return { data: null, error: slim.error, full: false };
  const full = await admin.from("jobs").select(FULL_JOB_COLUMNS).in("id", ids);
  return { data: full.data ?? null, error: full.error ?? null, full: true };
}

async function loadCacheState(
  admin: any,
  userId: string,
  recentOnly: boolean,
): Promise<CacheState | null> {
  // The cache is an optimisation: any failure (schema not yet migrated, a
  // transient read error, a malformed version) falls back to full computation.
  try {
    const [versionResult, rowResult] = await Promise.all([
      admin.rpc("recommendation_data_version"),
      admin.from("recommendation_results")
        .select("input_key,items,candidate_count")
        .eq("user_id", userId).eq("recent_only", recentOnly).maybeSingle(),
    ]);
    if (versionResult.error) throw versionResult.error;
    if (typeof versionResult.data !== "string" || !versionResult.data) {
      throw new Error("invalid recommendation data version");
    }
    if (rowResult.error) throw rowResult.error;
    return { dataVersion: versionResult.data, row: rowResult.data ?? null };
  } catch (error) {
    console.warn("recommendation cache unavailable", safeError(error));
    return null;
  }
}

export async function saveCachedSelection(
  admin: any,
  userId: string,
  recentOnly: boolean,
  inputKey: string,
  algorithmVersion: string,
  candidateCount: number,
  selected: Selected[],
): Promise<boolean> {
  const items: CachedSelection[] = selected.map((candidate) => ({
    job_id: candidate.jobId,
    company_id: candidate.companyId,
    score: candidate.score,
    parts: candidate.parts,
  }));
  try {
    const result = await admin.from("recommendation_results").upsert({
      user_id: userId,
      recent_only: recentOnly,
      input_key: inputKey,
      algorithm_version: algorithmVersion,
      candidate_count: candidateCount,
      items,
      computed_at: new Date().toISOString(),
    });
    if (result.error) throw result.error;
    return true;
  } catch (error) {
    console.warn("recommendation cache write failed", safeError(error));
    return false;
  }
}

export async function loadConfig(admin: any): Promise<RecommendationConfigRow> {
  // Read available columns so a function rollout before the optional migration
  // keeps the existing feed working; an absent boost flag remains disabled.
  const result = await admin.from("recommendation_config").select("*")
    .eq("id", "default").single();
  throwIfError(result.error, "recommendation config");
  return result.data as RecommendationConfigRow;
}

async function loadResumeContent(
  admin: any,
  userId: string,
  enabled: boolean,
): Promise<unknown | null> {
  if (!enabled) return null;
  try {
    const result = await admin.rpc("latest_resume_recommendation_content", {
      p_user_id: userId,
    });
    if (result.error) throw result.error;
    return result.data ?? null;
  } catch (error) {
    // Resume storage is an optional input. Schema rollout, malformed content,
    // and transient reads must all preserve quick-v1's existing ranking path.
    console.warn("resume recommendation content unavailable", safeError(error));
    return null;
  }
}

export async function loadOrCreateProfileEmbedding(
  admin: any,
  userId: string,
  document: string,
  config: RecommendationConfigRow,
): Promise<number[] | null> {
  const profileHash = await sha256Hex(`${config.algorithm_version}:${document}`);
  const cachedResult = await admin.from("profile_features").select(
    "profile_hash,embedding_model,embedding_dimensions,embedding",
  ).eq("user_id", userId).maybeSingle();
  throwIfError(cachedResult.error, "profile feature");
  const cached = cachedResult.data;
  if (
    cached?.profile_hash === profileHash &&
    cached.embedding_model === config.embedding_model &&
    cached.embedding_dimensions === config.embedding_dimensions
  ) return parseVector(cached.embedding);

  const apiKey = Deno.env.get("OPENAI_EMBEDDING_API_KEY");
  if (!apiKey) return null;
  const claimResult = await admin.rpc("claim_profile_embedding", {
    p_user_id: userId,
    p_profile_hash: profileHash,
  });
  if (claimResult.error) {
    console.warn(
      "profile embedding claim unavailable",
      claimResult.error.message,
    );
    return null;
  }
  if (claimResult.data !== true) return null;
  try {
    const response = await fetch("https://api.openai.com/v1/embeddings", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.embedding_model,
        input: document,
        dimensions: config.embedding_dimensions,
        encoding_format: "float",
      }),
      // Preserve the first-request latency budget. A timeout falls through to
      // a previous embedding or the structured-only scorer below.
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) throw new Error(`embedding HTTP ${response.status}`);
    const body = await response.json();
    const embedding = body?.data?.[0]?.embedding;
    if (
      !Array.isArray(embedding) ||
      embedding.length !== config.embedding_dimensions
    ) {
      throw new Error("embedding dimensions mismatch");
    }
    const saveResult = await admin.from("profile_features").upsert({
      user_id: userId,
      profile_hash: profileHash,
      algorithm_version: config.algorithm_version,
      taxonomy_version: config.taxonomy_version,
      embedding_model: config.embedding_model,
      embedding_dimensions: config.embedding_dimensions,
      embedding,
      updated_at: new Date().toISOString(),
    });
    throwIfError(saveResult.error, "profile feature save");
    return embedding;
  } catch (error) {
    console.warn("profile embedding unavailable", safeError(error));
    return null;
  } finally {
    const releaseResult = await admin.from("profile_embedding_claims").delete()
      .eq("user_id", userId).eq("profile_hash", profileHash);
    if (releaseResult.error) {
      console.warn(
        "profile embedding claim release failed",
        releaseResult.error.message,
      );
    }
  }
}

function parseVector(value: unknown): number[] | null {
  if (Array.isArray(value)) return value.map(Number);
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.map(Number) : null;
  } catch {
    return null;
  }
}

export function throwIfError(error: { message?: string } | null, label: string): void {
  if (error) throw new Error(`${label}: ${error.message ?? "query failed"}`);
}

export function safeError(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`.slice(0, 500)
    : "Unknown error";
}
