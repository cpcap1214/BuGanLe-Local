import {
  Condition,
  EMPTY_EVIDENCE,
  EvidenceDocument,
  EvidenceEntry,
  hash,
  jobDocument,
  normalizeEvidence,
  normalizeRequirements,
  Requirement,
} from "./match_contract.ts";
import { Profile, scoreMatch, workMonths } from "./match_engine.ts";

function eq(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, received ${
        JSON.stringify(actual)
      }`,
    );
  }
}

Deno.test("pursued degree checks the requested level", () =>
  eq(
    score([r("sd", "education", c("studying_degree", ["doctorate"]))], {
      ...p,
      job_search: { student_status: "studying", studying_degree: "master" },
    }).assessments[0].verdict,
    "not_met",
  ));
Deno.test("completed degree alone does not prove current non-enrollment", () =>
  eq(
    score(
      [r("student", "education", c("student", ["studying"]))],
      {},
      evidence([entry({ kind: "education", student_status: "not_studying" })]),
    ).assessments[0].verdict,
    "unknown",
  ));
Deno.test("graduation uses current program instead of record order", () =>
  eq(
    score(
      [r(
        "g",
        "education",
        c("graduation", [], { minimum: 2027, maximum: 2028 }),
        { hard: true },
      )],
      { ...p, job_search: { graduation_month: "2028-06" } },
      evidence([
        entry({
          kind: "education",
          student_status: "studying",
          graduation_month: "2028-06",
        }),
        entry({
          id: "older",
          kind: "education",
          student_status: "not_studying",
          graduation_month: "2024-06",
        }),
      ]),
    ).eligibility,
    "met",
  ));
Deno.test("recorded earlier degree does not contradict higher confirmed degree", () =>
  eq(
    score(
      [r("degree", "education", c("degree", ["master"]))],
      { ...p, job_search: { highest_education: "doctorate" } },
      evidence([
        entry({
          kind: "education",
          degree: "bachelor",
          student_status: "not_studying",
        }),
      ]),
    ).assessments[0].verdict,
    "matched",
  ));
const c = (
  kind: Condition["kind"],
  values: string[] = [],
  extra: Partial<Condition> = {},
): Condition => ({
  kind,
  values,
  minimum: null,
  maximum: null,
  full_time_only: false,
  ...extra,
});
const r = (
  id: string,
  dimension: Requirement["dimension"],
  condition: Condition,
  extra: Partial<Requirement> = {},
): Requirement => ({
  id,
  dimension,
  label: id,
  priority: "required",
  hard: false,
  quote: `Source: ${id}`,
  alternatives: [{ conditions: [condition] }],
  ...extra,
});
const skill = r("python", "skills", c("skill", ["Python"]));
const p: Profile = {
  core_skills: ["Python"],
  target_roles: ["Software Engineer"],
  preferred_cities: ["台北市"],
  job_search: {},
};
const entry = (extra: Partial<EvidenceEntry> = {}): EvidenceEntry => ({
  id: "e1",
  kind: "work",
  title: "Developer",
  description: "Built a Python API",
  skills: ["Python"],
  start_month: "2024-01",
  end_month: "2025-01",
  ongoing: false,
  degree: null,
  major: null,
  graduation_month: null,
  student_status: null,
  origin: "manual",
  ...extra,
});
const evidence = (entries: EvidenceEntry[] = []): EvidenceDocument => ({
  entries,
  confirmations: [],
});
const score = (
  rs: Requirement[] = [skill],
  profile: Profile = p,
  e: EvidenceDocument = EMPTY_EVIDENCE,
  complete = true,
) => scoreMatch("j", { requirements: rs, complete }, profile, e, [], "2026-09");
const confirm = (
  req: Requirement,
  answer: "yes" | "no" | "unsure",
): EvidenceDocument => ({
  entries: [],
  confirmations: [{
    job_id: "j",
    requirement_key: req.id,
    answer,
    note: "Self report",
  }],
});

Deno.test("exact supported skills yields deterministic 100", () => {
  eq(score().score, 100);
  eq(score(), score());
});
Deno.test("missing skill is unknown, not zero", () => {
  eq(score([skill], {}).score, null);
  eq(score([skill], {}).assessments[0].verdict, "unknown");
});
Deno.test("confirmed absence is zero", () =>
  eq(score([skill], p, confirm(skill, "no")).score, 0));
Deno.test("uncertain self report does not become a pass", () =>
  eq(score([skill], p, confirm(skill, "unsure")).score, null));
Deno.test("required versus preferred is weighted three to one", () => {
  const aws = r("aws", "skills", c("skill", ["AWS"]), {
    priority: "preferred",
  });
  eq(score([skill, aws], p, confirm(aws, "no")).score, 75);
});
Deno.test("unknown preferred requirement prevents full score", () =>
  eq(
    score([
      skill,
      r("aws", "skills", c("skill", ["AWS"]), { priority: "preferred" }),
    ]).score,
    null,
  ));
Deno.test("absent dimension not awarded 100", () =>
  eq(
    score().dimensions.find((d) => d.id === "education")?.status,
    "not_applicable",
  ));
Deno.test("incomplete source suppresses totals", () =>
  eq(score([skill], p, EMPTY_EVIDENCE, false).score, null));
Deno.test("empty JD is not a perfect match", () => eq(score([]).score, null));
Deno.test("preferences alone cannot form overall percentage", () =>
  eq(score([r("city", "preferences", c("city", ["Taipei"]))]).score, null));
Deno.test("hard failure overrides positive skill score", () => {
  const g = r(
    "graduation",
    "education",
    c("graduation", [], { minimum: 2027, maximum: 2028 }),
    { hard: true },
  );
  const result = score([skill, g], {
    ...p,
    job_search: { graduation_month: "2029-06" },
  });
  eq(result.eligibility, "not_met");
  eq(result.recommendation, "requirements_not_met");
});
Deno.test("graduation lower boundary inclusive", () =>
  eq(
    score([
      r(
        "g",
        "education",
        c("graduation", [], { minimum: 2027, maximum: 2028 }),
        { hard: true },
      ),
    ], { ...p, job_search: { graduation_month: "2027-01" } }).eligibility,
    "met",
  ));
Deno.test("graduation upper boundary inclusive", () =>
  eq(
    score([
      r(
        "g",
        "education",
        c("graduation", [], { minimum: 2027, maximum: 2028 }),
        { hard: true },
      ),
    ], { ...p, job_search: { graduation_month: "2028-12" } }).eligibility,
    "met",
  ));
Deno.test("unknown graduation does not claim eligibility", () =>
  eq(
    score([
      skill,
      r("g", "education", c("graduation", [], { minimum: 2027 }), {
        hard: true,
      }),
    ]).eligibility,
    "unknown",
  ));
Deno.test("student eligibility fails for explicitly not studying", () =>
  eq(
    score([r("s", "education", c("student", ["studying"]), { hard: true })], {
      ...p,
      job_search: { student_status: "not_studying" },
    }).eligibility,
    "not_met",
  ));
Deno.test("conflicting student sources require confirmation", () =>
  eq(
    score([r("s", "education", c("student", ["studying"]), { hard: true })], {
      ...p,
      job_search: { student_status: "not_studying" },
    }, evidence([entry({ kind: "education", student_status: "studying" })]))
      .eligibility,
    "unknown",
  ));
Deno.test("information management qualifies for CS or related field", () =>
  eq(
    score([
      r("f", "education", c("field", ["Computer Science", "related field"])),
    ], { ...p, job_search: { education_fields: ["Information Management"] } })
      .assessments[0].verdict,
    "matched",
  ));
Deno.test("unrelated field is not inferred as a fit", () =>
  eq(
    score([
      r("f", "education", c("field", ["Computer Science", "related field"])),
    ], { ...p, job_search: { education_fields: ["Accounting"] } })
      .assessments[0].verdict,
    "unknown",
  ));
Deno.test("higher degree has no excess credit", () =>
  eq(
    score([skill, r("d", "education", c("degree", ["bachelor"]))], {
      ...p,
      job_search: { highest_education: "doctorate" },
    }).score,
    100,
  ));
Deno.test("currently pursued degree not treated as obtained", () =>
  eq(
    score([r("d", "education", c("degree", ["master"]))], {
      ...p,
      job_search: { highest_education: "bachelor", studying_degree: "master" },
    }).assessments[0].verdict,
    "not_met",
  ));
Deno.test("OR alternative accepts any satisfied option", () =>
  eq(
    score([{
      ...skill,
      alternatives: [{ conditions: [c("skill", ["Python"])] }, {
        conditions: [c("skill", ["Java"])],
      }],
    }]).score,
    100,
  ));
Deno.test("AND requires every condition", () =>
  eq(
    score([{
      ...skill,
      alternatives: [{
        conditions: [c("skill", ["Python"]), c("skill", ["AWS"])],
      }],
    }]).score,
    null,
  ));
Deno.test("explicit career mismatch caps score", () => {
  const result = score([skill, r("role", "career", c("role", ["Accounting"]))]);
  eq(result.score, 59);
  eq(result.recommendation, "worth_trying");
});
Deno.test("backend intern belongs to software career", () =>
  eq(
    score([
      skill,
      r("role", "career", c("role", ["Backend Software Engineer Intern"])),
    ]).score,
    100,
  ));
Deno.test("mandatory city conflict has its own recommendation", () =>
  eq(
    score([skill, r("city", "preferences", c("city", ["新竹市"]))], {
      ...p,
      job_search: { city_requirement: "required" },
    }).recommendation,
    "preference_conflict",
  ));
Deno.test("unrestricted city preference passes known location", () =>
  eq(
    score([skill, r("city", "preferences", c("city", ["新竹市"]))], {
      ...p,
      preferred_cities: ["不限地點"],
    }).score,
    100,
  ));
Deno.test("overlapping employment periods counted once", () =>
  eq(
    workMonths(
      evidence([
        entry(),
        entry({ id: "e2", start_month: "2024-06", end_month: "2025-06" }),
      ]),
      true,
      "2026-09",
    ),
    17,
  ));
Deno.test("internship excluded from full-time-only experience", () =>
  eq(
    workMonths(evidence([entry({ kind: "internship" })]), true, "2026-09"),
    null,
  ));
Deno.test("projects cannot fabricate employment duration", () =>
  eq(
    workMonths(evidence([entry({ kind: "project" })]), false, "2026-09"),
    null,
  ));
Deno.test("ongoing employment grows with month", () =>
  eq(
    workMonths(
      evidence([
        entry({ start_month: "2026-01", end_month: null, ongoing: true }),
      ]),
      true,
      "2026-09",
    ),
    8,
  ));
Deno.test("semantic transfer receives half credit with referenced evidence", () => {
  const req = r("cap", "experience", c("capability", ["consumer products"]));
  const out = scoreMatch(
    "j",
    { complete: true, requirements: [req] },
    p,
    evidence([entry()]),
    [{
      requirement_id: req.id,
      verdict: "transferable",
      evidence_ids: ["e1"],
      explanation: "相關但不同情境",
    }],
    "2026-09",
  );
  eq(out.score, 50);
});
Deno.test("semantic reference to nonexistent evidence rejected", () => {
  const req = r("cap", "experience", c("capability", ["consumer products"]));
  eq(
    scoreMatch(
      "j",
      { complete: true, requirements: [req] },
      p,
      EMPTY_EVIDENCE,
      [{
        requirement_id: req.id,
        verdict: "direct",
        evidence_ids: ["invented"],
        explanation: "fake",
      }],
      "2026-09",
    ).score,
    null,
  );
});
Deno.test("semantic reasoning cannot override hard authorization", () => {
  const req = r("auth", "experience", c("authorization", ["Taiwan"]), {
    hard: true,
  });
  eq(
    scoreMatch(
      "j",
      { complete: true, requirements: [req] },
      p,
      evidence([entry()]),
      [{
        requirement_id: req.id,
        verdict: "direct",
        evidence_ids: ["e1"],
        explanation: "fake",
      }],
      "2026-09",
    ).eligibility,
    "unknown",
  );
});
Deno.test("stable hash ignores object key order", async () =>
  eq(await hash({ a: 1, b: 2 }), await hash({ b: 2, a: 1 })));
Deno.test("changed evidence invalidates hash", async () => {
  if (await hash(evidence()) === await hash(evidence([entry()]))) {
    throw Error("same hash");
  }
});
Deno.test("source quotes preserve literal punctuation", async () => {
  const doc = jobDocument({
    description: 'Experience with "Python" required.',
  });
  const req = r("x", "skills", c("skill", ["Python"]), {
    quote: 'Experience with "Python" required.',
  });
  eq(
    (await normalizeRequirements({ complete: true, requirements: [req] }, doc))
      .requirements.length,
    1,
  );
});
Deno.test("invented JD quote rejected", async () => {
  let failed = false;
  try {
    await normalizeRequirements(
      { complete: true, requirements: [skill] },
      "different document",
    );
  } catch {
    failed = true;
  }
  eq(failed, true);
});
Deno.test("invalid evidence dates rejected", () => {
  let failed = false;
  try {
    normalizeEvidence(evidence([entry({ end_month: "2023-01" })]));
  } catch {
    failed = true;
  }
  eq(failed, true);
});
Deno.test("duplicate evidence IDs rejected", () => {
  let failed = false;
  try {
    normalizeEvidence(evidence([entry(), entry()]));
  } catch {
    failed = true;
  }
  eq(failed, true);
});
Deno.test("self report is scoped to job and requirement", () => {
  const doc = confirm(skill, "no");
  doc.confirmations[0].job_id = "other";
  eq(score([skill], p, doc).score, 100);
});

Deno.test("flexible city mismatch does not masquerade as missing qualification", () => {
  const result = score([skill, r("city", "preferences", c("city", ["新竹市"]))]);
  eq(result.score, 80);
  eq(result.recommendation, "apply");
});
