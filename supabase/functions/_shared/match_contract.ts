export const MATCH_VERSION = "match-v1.0.2";
export const DIMENSIONS = [
  "skills",
  "experience",
  "education",
  "career",
  "preferences",
] as const;
export type Dimension = typeof DIMENSIONS[number];
export const KINDS = [
  "skill",
  "years",
  "degree",
  "studying_degree",
  "field",
  "student",
  "graduation",
  "role",
  "city",
  "industry",
  "work_mode",
  "employment",
  "authorization",
  "language",
  "capability",
  "availability",
] as const;
export type Kind = typeof KINDS[number];
export type Verdict = "matched" | "partial" | "not_met" | "unknown";
export interface EvidenceEntry {
  id: string;
  kind: "work" | "internship" | "project" | "research" | "education";
  title: string;
  start_month: string | null;
  end_month: string | null;
  ongoing: boolean;
  description: string;
  skills: string[];
  degree: string | null;
  major: string | null;
  graduation_month: string | null;
  student_status: "studying" | "not_studying" | null;
  origin: "manual" | "cv";
}
export interface Confirmation {
  job_id: string;
  requirement_key: string;
  answer: "yes" | "no" | "unsure";
  note: string;
}
export interface EvidenceDocument {
  entries: EvidenceEntry[];
  confirmations: Confirmation[];
}
export interface Condition {
  kind: Kind;
  values: string[];
  minimum: number | null;
  maximum: number | null;
  full_time_only: boolean;
}
export interface Requirement {
  id: string;
  dimension: Dimension;
  label: string;
  priority: "required" | "preferred";
  hard: boolean;
  quote: string;
  alternatives: { conditions: Condition[] }[];
}
export interface Requirements {
  requirements: Requirement[];
  complete: boolean;
}
export interface Proof {
  id: string;
  text: string;
}
export interface Relation {
  requirement_id: string;
  verdict: "direct" | "transferable" | "unknown";
  evidence_ids: string[];
  explanation: string;
}
export const EMPTY_EVIDENCE: EvidenceDocument = {
  entries: [],
  confirmations: [],
};
export class MatchError extends Error {
  constructor(public code: string, public status = 400) {
    super(code);
  }
}
const str = (max = 2000) => ({ type: "string", maxLength: max });
const nullable = (max = 100) => ({ type: ["string", "null"], maxLength: max });
const choice = (values: readonly string[]) => ({
  type: "string",
  enum: values,
});
const array = (items: unknown, maxItems: number) => ({
  type: "array",
  items,
  maxItems,
});
const object = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
export const ENTRY_SCHEMA = object({
  id: str(80),
  kind: choice(["work", "internship", "project", "research", "education"]),
  title: str(150),
  start_month: nullable(7),
  end_month: nullable(7),
  ongoing: { type: "boolean" },
  description: str(2000),
  skills: array(str(80), 30),
  degree: nullable(40),
  major: nullable(120),
  graduation_month: nullable(7),
  student_status: {
    type: ["string", "null"],
    enum: ["studying", "not_studying", null],
  },
  origin: choice(["manual", "cv"]),
});
export const BACKGROUND_SCHEMA = array(ENTRY_SCHEMA, 20);
const conditionSchema = object({
  kind: choice(KINDS),
  values: array(str(150), 10),
  minimum: { type: ["number", "null"] },
  maximum: { type: ["number", "null"] },
  full_time_only: { type: "boolean" },
});
export const REQUIREMENTS_SCHEMA = object({
  complete: { type: "boolean" },
  requirements: array(
    object({
      id: str(80),
      dimension: choice(DIMENSIONS),
      label: str(200),
      priority: choice(["required", "preferred"]),
      hard: { type: "boolean" },
      quote: str(1200),
      alternatives: array(object({ conditions: array(conditionSchema, 8) }), 6),
    }),
    40,
  ),
});
export const RELATIONS_SCHEMA = object({
  relations: array(
    object({
      requirement_id: str(80),
      verdict: choice(["direct", "transferable", "unknown"]),
      evidence_ids: array(str(80), 8),
      explanation: str(500),
    }),
    40,
  ),
});

export function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
export function validMonth(v: unknown): v is string {
  return typeof v === "string" && /^(19|20)\d{2}-(0[1-9]|1[0-2])$/.test(v);
}
function text(v: unknown, max: number): string {
  if (typeof v !== "string" || v.length > max) {
    throw new MatchError("invalid_data");
  }
  return v.trim();
}
function optional(v: unknown, max: number): string | null {
  return v == null ? null : text(v, max) || null;
}
export function normalizeEvidence(value: unknown): EvidenceDocument {
  if (
    !isRecord(value) || !Array.isArray(value.entries) ||
    !Array.isArray(value.confirmations) || value.entries.length > 20 ||
    value.confirmations.length > 200
  ) throw new MatchError("invalid_data");
  const entries = value.entries.map((raw): EvidenceEntry => {
    if (!isRecord(raw)) throw new MatchError("invalid_data");
    const e = {
      id: text(raw.id, 80),
      kind: text(raw.kind, 20),
      title: text(raw.title, 150),
      start_month: optional(raw.start_month, 7),
      end_month: optional(raw.end_month, 7),
      ongoing: raw.ongoing,
      description: text(raw.description, 2000),
      skills: Array.isArray(raw.skills)
        ? [...new Set(raw.skills.map((s) => text(s, 80)).filter(Boolean))]
        : [],
      degree: optional(raw.degree, 40),
      major: optional(raw.major, 120),
      graduation_month: optional(raw.graduation_month, 7),
      student_status: raw.student_status ?? null,
      origin: raw.origin,
    };
    if (
      !e.id || !e.title ||
      !["work", "internship", "project", "research", "education"].includes(
        e.kind,
      ) || typeof e.ongoing !== "boolean" || e.skills.length > 30 ||
      !["manual", "cv"].includes(String(e.origin)) ||
      ![null, "studying", "not_studying"].includes(
        e.student_status as string | null,
      )
    ) throw new MatchError("invalid_data");
    for (const month of [e.start_month, e.end_month, e.graduation_month]) {
      if (month != null && !validMonth(month)) {
        throw new MatchError("invalid_data");
      }
    }
    if (
      e.start_month && e.end_month && e.start_month > e.end_month ||
      e.ongoing && e.end_month
    ) throw new MatchError("invalid_dates");
    return e as EvidenceEntry;
  });
  if (new Set(entries.map((e) => e.id)).size !== entries.length) {
    throw new MatchError("invalid_data");
  }
  const confirmations = value.confirmations.map((raw): Confirmation => {
    if (!isRecord(raw)) throw new MatchError("invalid_data");
    const c = {
      job_id: text(raw.job_id, 200),
      requirement_key: text(raw.requirement_key, 80),
      answer: text(raw.answer, 10),
      note: text(raw.note, 1000),
    };
    if (
      !c.job_id || !/^[a-f0-9]{64}$/.test(c.requirement_key) ||
      !["yes", "no", "unsure"].includes(c.answer)
    ) throw new MatchError("invalid_data");
    return c as Confirmation;
  });
  if (
    new Set(confirmations.map((c) => c.job_id + c.requirement_key)).size !==
      confirmations.length
  ) throw new MatchError("invalid_data");
  return { entries, confirmations };
}
export async function hash(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(stable(value));
  return [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map(
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (isRecord(v)) {
    return `{${
      Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + stable(v[k]))
        .join(",")
    }}`;
  }
  return JSON.stringify(v) ?? "null";
}
export function jobDocument(payload: Record<string, unknown>): string {
  // Never silently truncate qualifications: incomplete source cannot yield a full score.
  const flatten = (v: unknown): string =>
    Array.isArray(v)
      ? v.map(flatten).join("\n")
      : isRecord(v)
      ? Object.entries(v).map(([k, v]) => `${k}: ${flatten(v)}`).join("\n")
      : v == null
      ? ""
      : String(v);
  return Object.entries({
    title: payload.title,
    locations: payload.locations,
    work_mode: payload.work_mode,
    employment_type: payload.employment_type,
    canonical_job_type: payload.job_type,
    qualifications: payload.qualifications,
    responsibilities: payload.responsibilities,
    description: payload.description,
  }).map(([k, v]) => `${k}:\n${flatten(v)}`).join("\n\n");
}
export async function normalizeRequirements(
  value: unknown,
  document: string,
): Promise<Requirements> {
  if (
    !isRecord(value) || typeof value.complete !== "boolean" ||
    !Array.isArray(value.requirements) || value.requirements.length > 40
  ) throw new MatchError("ai_invalid_output", 502);
  const parsed: Requirement[] = [];
  for (const raw of value.requirements) {
    if (
      isRecord(raw) && typeof raw.quote === "string" &&
      !document.includes(raw.quote)
    ) {
      console.info(
        JSON.stringify({
          scope: "match_requirement_validation",
          diagnostic: "quote_not_found",
        }),
      );
    }
    if (
      !isRecord(raw) || !DIMENSIONS.includes(raw.dimension as Dimension) ||
      !["required", "preferred"].includes(String(raw.priority)) ||
      typeof raw.hard !== "boolean" || typeof raw.quote !== "string" ||
      !raw.quote.trim() || !document.includes(raw.quote) ||
      !Array.isArray(raw.alternatives) || !raw.alternatives.length ||
      raw.alternatives.length > 6
    ) throw new MatchError("ai_invalid_output", 502);
    const alternatives = raw.alternatives.map((a) => {
      if (
        !isRecord(a) || !Array.isArray(a.conditions) || !a.conditions.length ||
        a.conditions.length > 8
      ) throw new MatchError("ai_invalid_output", 502);
      return {
        conditions: a.conditions.map((c) => {
          if (
            !isRecord(c) || !KINDS.includes(c.kind as Kind) ||
            !Array.isArray(c.values) || c.values.length > 10 ||
            c.values.some((v) => typeof v !== "string" || v.length > 150) ||
            typeof c.full_time_only !== "boolean"
          ) throw new MatchError("ai_invalid_output", 502);
          if (
            c.kind === "skill" && c.values.length !== 1
          ) throw new MatchError("ai_invalid_output", 502);
          for (const n of [c.minimum, c.maximum]) {
            if (
              n !== null &&
              (typeof n !== "number" || !Number.isFinite(n) || n < 0 ||
                n > 2100)
            ) throw new MatchError("ai_invalid_output", 502);
          }
          if (
            c.minimum !== null && c.maximum !== null &&
            Number(c.minimum) > Number(c.maximum)
          ) throw new MatchError("ai_invalid_output", 502);
          return c as unknown as Condition;
        }),
      };
    });
    const allowedHard = alternatives.every((a) =>
      a.conditions.every((c) =>
        [
          "years",
          "degree",
          "studying_degree",
          "student",
          "graduation",
          "authorization",
          "language",
        ].includes(c.kind)
      )
    );
    const kinds = alternatives.flatMap((a) => a.conditions.map((c) => c.kind));
    const kindDimension: Partial<Record<Kind, Dimension>> = {
      skill: "skills",
      language: "skills",
      years: "experience",
      capability: "experience",
      degree: "education",
      studying_degree: "education",
      field: "education",
      student: "education",
      graduation: "education",
      role: "career",
      city: "preferences",
      industry: "preferences",
      work_mode: "preferences",
      employment: "preferences",
      availability: "preferences",
      authorization: "preferences",
    };
    const mapped = [...new Set(kinds.map((k) => kindDimension[k]))];
    const dimension = mapped.length === 1
      ? mapped[0]!
      : raw.dimension as Dimension;
    const preferred =
      /\bpreferred\b|nice.to.have|a plus|加分|尤佳|優先/i.test(raw.quote) &&
      !/\bmust\b|\brequired\b|必須|必要/i.test(raw.quote);
    const priority = preferred
      ? "preferred"
      : raw.priority as "required" | "preferred";
    const explicit =
      /\bmust\b|\brequired\b|\bat least\b|\bminimum\b|\bfluen(?:t|cy)\b|必須|須具|至少|必要|限定/i
        .test(raw.quote);
    const r = {
      dimension,
      label: text(raw.label, 200),
      priority,
      hard: raw.hard && allowedHard && priority === "required" && explicit,
      quote: raw.quote,
      alternatives,
    };
    if (!r.label) throw new MatchError("ai_invalid_output", 502);
    parsed.push({ ...r, id: await hash(r) });
  }
  return {
    complete: value.complete,
    requirements: [...new Map(parsed.map((r) => [r.id, r])).values()],
  };
}
