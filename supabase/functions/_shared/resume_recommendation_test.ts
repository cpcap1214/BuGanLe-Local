import { resumeMatchBoost, resumeSignals } from "./resume_recommendation.ts";
import type { JobFeatureRow, TaxonomyRow } from "./recommendation.ts";

const taxonomy: TaxonomyRow[] = [
  { kind: "role", id: "software_engineer", label_zh: "軟體工程師", label_en: "Software Engineer", aliases: ["Developer"] },
  { kind: "skill", id: "typescript", label_zh: "TypeScript", label_en: "TypeScript", aliases: ["TS"] },
  { kind: "skill", id: "postgresql", label_zh: "PostgreSQL", label_en: "PostgreSQL", aliases: ["Postgres"] },
];
const feature = (roles: string[], skills: string[]): JobFeatureRow => ({
  job_id: "job", role_ids: roles, skill_ids: skills, industry_ids: [], city_ids: [],
  min_experience_years: null, seniority: null, inferred_work_mode: null,
});
function assertEquals(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

Deno.test("resume signals use base career evidence and exclude tailored job content", () => {
  const signals = resumeSignals(JSON.stringify({
    job: { title: "Software Engineer", description: "TypeScript PostgreSQL" },
    base: { summary: "Developer", skills: "TypeScript", entries: [] },
    resume: { summary: "", skills: "PostgreSQL", entries: [] },
  }), taxonomy);
  assertEquals(signals, { roleIds: ["software_engineer"], skillIds: ["typescript"] });
});

Deno.test("resume boost is bounded and rewards role-skill alignment", () => {
  const signals = { roleIds: ["software_engineer"], skillIds: ["typescript", "postgresql"] };
  assertEquals(resumeMatchBoost(signals, feature(["software_engineer"], ["typescript", "postgresql"])), 0.1);
  assertEquals(resumeMatchBoost(signals, feature([], ["typescript", "missing"])), 0.03);
  assertEquals(resumeMatchBoost(signals, feature(["other"], ["missing"])), 0);
  assertEquals(resumeMatchBoost(null, feature(["software_engineer"], ["typescript"])), 0);
});

Deno.test("invalid resume content safely produces no signals", () => {
  assertEquals(resumeSignals("not json", taxonomy), null);
  assertEquals(resumeSignals({ job: { description: "TypeScript" } }, taxonomy), null);
});

Deno.test("demonstration resumes never supply personal career evidence", () => {
  assertEquals(resumeSignals({ demo: true, base: { summary: "Developer", skills: "TypeScript" } }, taxonomy), null);
});
