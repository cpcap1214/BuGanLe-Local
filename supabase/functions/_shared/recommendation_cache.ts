import type { CanonicalProfile } from "./recommendation.ts";
import { sha256Hex } from "./recommendation.ts";
import type { ResumeSignals } from "./resume_recommendation.ts";

/** One ranked recommendation exactly as selectRecommendations returned it. */
export interface CachedSelection {
  job_id: string;
  company_id: string;
  score: number;
  parts: Record<string, number>;
}

export interface CachedResultRow {
  input_key: string;
  items: unknown;
  candidate_count: number;
}

export interface CacheKeyInput {
  algorithmVersion: string;
  taxonomyVersion: string;
  embeddingModel: string;
  embeddingDimensions: number;
  recentOnly: boolean;
  dataVersion: string;
  now: Date;
  profile: CanonicalProfile;
  preferences: Array<{ job_id: string; state: string; reason_code: string | null }>;
  resume: ResumeSignals | null;
}

/**
 * Hash every input that can change the ranked selection. The UTC day matches
 * the exploration seed in selectRecommendations, so a cached list never
 * outlives the day whose exploration picks it contains.
 */
export function recommendationInputKey(input: CacheKeyInput): Promise<string> {
  const preferences = input.preferences
    .map((row) => [row.job_id, row.state, row.reason_code ?? ""])
    .sort((a, b) => a.join("\u0000").localeCompare(b.join("\u0000")));
  return sha256Hex(JSON.stringify({
    v: 1,
    algorithm: input.algorithmVersion,
    taxonomy: input.taxonomyVersion,
    embedding: [input.embeddingModel, input.embeddingDimensions],
    recent: input.recentOnly,
    data: input.dataVersion,
    day: input.now.toISOString().slice(0, 10),
    profile: input.profile,
    preferences,
    resume: input.resume,
  }));
}

/** Returns null for anything that is not a well-formed cached selection. */
export function parseCachedSelection(value: unknown): CachedSelection[] | null {
  if (!Array.isArray(value)) return null;
  const result: CachedSelection[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const { job_id, company_id, score, parts } = item as Record<string, unknown>;
    if (typeof job_id !== "string" || !job_id) return null;
    if (typeof company_id !== "string") return null;
    if (typeof score !== "number" || !Number.isFinite(score)) return null;
    if (!parts || typeof parts !== "object" || Array.isArray(parts)) return null;
    const numericParts: Record<string, number> = {};
    for (const [name, part] of Object.entries(parts)) {
      if (typeof part !== "number" || !Number.isFinite(part)) return null;
      numericParts[name] = part;
    }
    result.push({ job_id, company_id, score, parts: numericParts });
  }
  return result;
}
