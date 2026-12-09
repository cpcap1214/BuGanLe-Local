import { assessSearchFit, employmentKind } from "./job_search.ts";
import { canonicalizeProfile, type JobFeatureRow } from "./recommendation.ts";

const feature: JobFeatureRow = {
  job_id: "job",
  role_ids: [],
  skill_ids: [],
  industry_ids: [],
  city_ids: [],
  min_experience_years: null,
  seniority: null,
  inferred_work_mode: null,
};
function profile(job_search: Record<string, unknown> = {}) {
  return canonicalizeProfile({
    current_title: "Engineer",
    experience_range: "three_to_five",
    current_city: null,
    core_skills: [],
    target_roles: [],
    preferred_cities: [],
    preferred_industries: [],
    preferred_work_mode: "any",
    job_search,
  }, []);
}
function fit(
  answers: Record<string, unknown>,
  minimum: string[] = [],
  payload = {},
  overrides = {},
) {
  return assessSearchFit(profile(answers), { ...feature, ...overrides }, {
    title: "Engineer Intern",
    job_type: "internship",
    qualifications: { minimum },
    ...payload,
  }, new Date("2026-09-04"));
}
function equal(actual: unknown, expected: unknown) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  }
}

Deno.test("canonical type overrides raw schedule and title", () => {
  equal(employmentKind({ title: "Engineer Intern", employment_type: "Full time", job_type: "internship" }), "internship");
  equal(employmentKind({ title: "Engineer", description: "Mentor interns", job_type: "regular" }), "full_time");
  equal(employmentKind({ title: "Engineer Intern", employment_type: "internship" }), null);
});
Deno.test("selected types exclude unknowns and known conflicts", () => {
  equal(fit({ job_types: ["full_time"] }).eligible, false);
  equal(fit({ job_types: ["full_time", "internship"] }).eligible, true);
  for (const job_type of ["unknown", "other", "regular"]) {
    equal(fit({ job_types: ["internship"] }, [], { job_type }).eligible, false);
  }
  equal(fit({}, [], { job_type: "unknown" }).eligible, true);
  equal(fit({ job_types: ["full_time"] }, [], { job_type: "regular" }).eligible, true);
});
Deno.test("missing salary and missing job requirements never exclude a user", () => {
  equal(
    fit({
      highest_education: "bachelor",
      internship_days: "3",
      travel: "no",
      nights: "no",
    }).eligible,
    true,
  );
  equal(fit({}).adjustment, 0);
});
Deno.test("minimum internship days and duration are checked separately", () => {
  equal(fit({ internship_days: "3" }, ["At least 5 days per week"]).conflicts, [
    "internship_days",
  ]);
  equal(fit({ internship_days: "3" }, ["每週至少 2 天"]).eligible, true);
  equal(fit({ internship_months: "3" }, ["Minimum of 6 months"]).conflicts, [
    "internship_months",
  ]);
  equal(
    fit({ internship_months: "12" }, ["Minimum of 18 months"]).eligible,
    true,
  );
  equal(
    fit({ internship_days: "2" }, ["5 days per week preferred"]).eligible,
    true,
  );
});
Deno.test("enrollment is different from holding a completed degree", () => {
  equal(
    fit({ highest_education: "master", student_status: "not_studying" }, [
      "Must be enrolled in a university",
    ]).eligible,
    false,
  );
  equal(
    fit({ student_status: "studying" }, ["Must be enrolled in a university"])
      .eligible,
    true,
  );
  equal(fit({}, ["Must be enrolled in a university"]).eligible, true);
});
Deno.test("degree affects ranking without rewarding a higher degree above the requirement", () => {
  equal(
    fit(
      {
        highest_education: "other",
        studying_degree: "other",
        student_status: "studying",
        graduation_month: "2027-06",
        full_time_start: "2027-07",
      },
      ["Master's degree required"],
      { title: "Engineer", job_type: "regular", employment_type: "full_time" },
    ).adjustment,
    0,
  );
  const bachelor = fit({ highest_education: "bachelor" }, [
    "Bachelor's degree required",
  ]);
  equal(
    bachelor.adjustment,
    fit({ highest_education: "doctorate" }, ["Bachelor's degree required"])
      .adjustment,
  );
  equal(
    fit({ highest_education: "bachelor" }, ["Master's degree required"])
      .adjustment,
    -0.15,
  );
  equal(
    fit({ highest_education: "bachelor" }, [
      "Master's degree or equivalent experience",
    ]).adjustment,
    0,
  );
  equal(
    fit({ highest_education: "bachelor" }, ["PhD preferred"]).adjustment,
    0,
  );
});
Deno.test("a pursuing degree counts only for a regular job starting after graduation", () => {
  const answers = {
    highest_education: "bachelor",
    student_status: "studying",
    studying_degree: "master",
    graduation_month: "2027-06",
    full_time_start: "2027-07",
    internship_start: "anytime",
  };
  equal(fit(answers, ["Master's degree required"]).adjustment, -0.15);
  equal(
    fit(answers, ["Master's degree required"], {
      title: "Engineer",
      job_type: "regular", employment_type: "full_time",
    }).adjustment,
    0.025,
  );
});
Deno.test("career changers use relevant experience, never total unrelated years", () => {
  equal(
    profile({ career_change: "yes", related_experience: "none" })
      .experienceYears,
    0,
  );
  equal(profile({ career_change: "yes" }).experienceYears, null);
  equal(profile({ career_change: "no" }).experienceYears, 5);
});
Deno.test("hard location and work mode require known conflicts", () => {
  const p = {
    ...profile({
      city_requirement: "required",
      work_mode_requirement: "required",
    }),
    cityIds: ["taipei"],
    workMode: "remote" as const,
  };
  equal(assessSearchFit(p, feature, {}, new Date()).eligible, true);
  equal(
    assessSearchFit(
      p,
      { ...feature, city_ids: ["tainan"], inferred_work_mode: "onsite" },
      { locations: [{ city: "台南市" }], work_mode: "onsite" },
      new Date(),
    ).conflicts,
    ["city", "work_mode"],
  );
  equal(
    assessSearchFit(
      p,
      { ...feature, city_ids: ["tainan"], inferred_work_mode: "remote" },
      { locations: [{ city: "台南市" }], work_mode: "remote" },
      new Date(),
    ).eligible,
    true,
  );
});
Deno.test("start dates compare the correct job type and ignore application deadlines", () => {
  const answers = { internship_start: "2027-08", full_time_start: "2027-06" };
  equal(fit(answers, [], { description: "Start date: 2027-07-01" }).conflicts, [
    "start_month",
  ]);
  equal(
    fit(answers, [], {
      title: "Engineer",
      job_type: "regular", employment_type: "full_time",
      description: "Start date: 2027-07-01",
    }).eligible,
    true,
  );
  equal(
    fit(answers, [], { description: "Deadline: 2027-07-01" }).eligible,
    true,
  );
});
Deno.test("required shifts and travel conflict, optional or negated conditions do not", () => {
  equal(
    fit({ shifts: "no", nights: "no", travel: "no" }, [
      "Must work rotating shifts",
      "Must work night shifts",
      "Travel is required",
    ]).conflicts,
    ["shifts", "nights", "travel"],
  );
  equal(fit({ travel: "no" }, ["No travel required"]).eligible, true);
  equal(fit({ shifts: "no" }, ["Shift work preferred"]).eligible, true);
});
Deno.test("availability changes do not regenerate a semantic embedding", () => {
  equal(
    profile({
      job_types: ["internship", "full_time"],
      internship_start: "anytime",
    }).document,
    profile({
      job_types: ["full_time", "internship"],
      internship_start: "2027-06",
    }).document,
  );
});
