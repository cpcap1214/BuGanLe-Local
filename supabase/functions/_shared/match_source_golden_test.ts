import {
  EMPTY_EVIDENCE,
  EvidenceDocument,
  normalizeRequirements,
  Requirement,
} from "./match_contract.ts";
import { scoreMatch } from "./match_engine.ts";

// Source snapshots read from active official-source job payloads, 2026-09-04.
// Profiles below are synthetic; expected labels are explicit, not model-graded.
const sources = [
  {
    url:
      "https://abb.wd3.myworkdayjobs.com/en-US/External_Career_Page/job/Taipei-City-Taipei-City-Taiwan/Product-Marketing-Director_JR00028913",
    quote:
      "Technical background (a master's degree in electronic or electrical engineering) is preferred",
    dimension: "education",
    kind: "degree",
    values: ["master"],
    priority: "preferred",
    hard: false,
  },
  {
    url:
      "https://abb.wd3.myworkdayjobs.com/en-US/External_Career_Page/job/Taipei-City-Taipei-City-Taiwan/EL-Product-Technical-Support_JR00035975",
    quote:
      "Knowledge of low voltage breaker, ACB, MCCB, MCB, meters and contactors",
    dimension: "skills",
    kind: "skill",
    values: ["low voltage breaker"],
    priority: "required",
    hard: false,
  },
  {
    url:
      "https://abb.wd3.myworkdayjobs.com/en-US/External_Career_Page/job/Taipei-City-Taipei-City-Taiwan/Traction-Sales_JR00036514",
    quote: "Fluency in Mandarin and English for professional communication.",
    dimension: "skills",
    kind: "language",
    values: ["Mandarin", "English"],
    priority: "required",
    hard: true,
  },
];
const personas = [
  {
    name: "CS student without completed degree",
    answer: null,
    expected: ["unknown", "unknown", "unknown"],
    profile: {
      core_skills: ["Python"],
      target_roles: ["Software Engineer"],
      job_search: { student_status: "studying", studying_degree: "bachelor" },
    },
  },
  {
    name: "bachelor engineering graduate",
    answer: null,
    expected: ["not_met", "unknown", "unknown"],
    profile: {
      core_skills: ["AutoCAD"],
      target_roles: ["Electrical Engineer"],
      job_search: {
        highest_education: "bachelor",
        student_status: "not_studying",
      },
    },
  },
  {
    name: "marketing career changer",
    answer: null,
    expected: ["not_met", "unknown", "unknown"],
    profile: {
      core_skills: ["Excel"],
      target_roles: ["Product Manager"],
      job_search: { highest_education: "bachelor", career_change: "yes" },
    },
  },
  {
    name: "experienced breaker engineer",
    answer: null,
    expected: ["matched", "matched", "unknown"],
    profile: {
      core_skills: ["low voltage breaker"],
      target_roles: ["Electrical Engineer"],
      job_search: { highest_education: "master" },
    },
  },
  {
    name: "student explicitly meets criterion",
    answer: "yes",
    expected: "matched",
  },
  {
    name: "graduate explicitly meets criterion",
    answer: "yes",
    expected: "matched",
  },
  {
    name: "career changer explicitly lacks criterion",
    answer: "no",
    expected: "not_met",
  },
  {
    name: "experienced explicitly lacks criterion",
    answer: "no",
    expected: "not_met",
  },
  { name: "student unsure", answer: "unsure", expected: "unknown" },
  { name: "experienced unsure", answer: "unsure", expected: "unknown" },
];
for (const [sourceIndex, source] of sources.entries()) {
  for (const persona of personas) {
    Deno.test(`source golden: ${source.url.split("/").at(-1)} / ${persona.name}`, async () => {
      const raw = {
        id: "source",
        label: source.quote,
        dimension: source.dimension,
        quote: source.quote,
        priority: source.priority,
        hard: source.hard,
        alternatives: [{
          conditions: [{
            kind: source.kind,
            values: source.values,
            minimum: null,
            maximum: null,
            full_time_only: false,
          }],
        }],
      };
      // Label length is bounded for UI; quote retains exact complete source text.
      raw.label = raw.label.slice(0, 200);
      const requirements = await normalizeRequirements({
        complete: true,
        requirements: [raw],
      }, source.quote);
      const req = requirements.requirements[0] as Requirement;
      const e: EvidenceDocument = persona.answer
        ? {
          entries: [],
          confirmations: [{
            job_id: "j",
            requirement_key: req.id,
            answer: persona.answer as "yes" | "no" | "unsure",
            note: "Synthetic, explicitly supplied answer",
          }],
        }
        : EMPTY_EVIDENCE;
      const result = scoreMatch(
        "j",
        requirements,
        persona.profile ??
          {
            core_skills: ["Python"],
            target_roles: ["Software Engineer"],
            job_search: {},
          },
        e,
        [],
        "2026-09",
      );
      if (
        result.assessments[0].verdict !==
          (Array.isArray(persona.expected)
            ? persona.expected[sourceIndex]
            : persona.expected)
      ) {
        throw Error(`Unexpected ${result.assessments[0].verdict}`);
      }
      if (
        source.priority === "preferred" && result.eligibility === "not_met"
      ) throw Error("Preferred became an eligibility gate");
      if (
        persona.answer === null &&
        result.assessments[0].verdict === "unknown" && result.score !== null
      ) throw Error("Unmentioned skills became a score");
    });
  }
}
