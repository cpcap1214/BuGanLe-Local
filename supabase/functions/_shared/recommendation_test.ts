import {
  canonicalizeProfile,
  recommendationReasons,
  compareSkills,
  decodeCursor,
  encodeCursor,
  feedbackAdjustment,
  JobFeatureRow,
  scoreCandidate,
  selectRecommendations,
} from "./recommendation.ts";

Deno.test("detail skill match returns exact matched and missing labels", () => {
  const taxonomy = [
    {
      kind: "skill" as const,
      id: "python",
      label_zh: "Python",
      label_en: "Python",
      aliases: ["py"],
    },
    {
      kind: "skill" as const,
      id: "sql",
      label_zh: "SQL",
      label_en: "SQL",
      aliases: [],
    },
    {
      kind: "skill" as const,
      id: "aws",
      label_zh: "AWS",
      label_en: "AWS",
      aliases: [],
    },
  ];
  const profile = canonicalizeProfile({
    current_title: null,
    experience_range: null,
    current_city: null,
    core_skills: ["py", "SQL"],
    target_roles: [],
    preferred_cities: [],
    preferred_industries: [],
    preferred_work_mode: null,
  }, taxonomy);
  assertEquals(
    compareSkills(profile, {
      ...feature,
      skill_ids: ["python", "sql", "aws", "sql"],
    }, taxonomy),
    {
      matched: 2,
      total: 3,
      score: 2 / 3,
      matched_skills: ["Python", "SQL"],
      missing_skills: ["AWS"],
    },
  );
});

Deno.test("job without structured skills has no detail skill score", () => {
  const profile = canonicalizeProfile({
    current_title: null,
    experience_range: null,
    current_city: null,
    core_skills: ["Python"],
    target_roles: [],
    preferred_cities: [],
    preferred_industries: [],
    preferred_work_mode: null,
  }, []);
  assertEquals(compareSkills(profile, { ...feature, skill_ids: [] }, []), null);
});

const feature: JobFeatureRow = {
  job_id: "job-1",
  role_ids: ["software_engineer"],
  skill_ids: ["python", "sql", "git"],
  industry_ids: ["technology_software"],
  city_ids: ["taipei_city"],
  min_experience_years: 2,
  seniority: "entry",
  inferred_work_mode: "remote",
};

Deno.test("unknown soft preferences are neutral", () => {
  const profile = canonicalizeProfile({
    current_title: "Engineer",
    experience_range: null,
    current_city: null,
    core_skills: [],
    target_roles: [],
    preferred_cities: ["不限地點"],
    preferred_industries: [],
    preferred_work_mode: "any",
  }, []);
  const result = scoreCandidate({
    semanticSimilarity: null,
    profile,
    feature: {
      ...feature,
      role_ids: [],
      skill_ids: [],
      city_ids: [],
      industry_ids: [],
    },
    postedAt: null,
    firstSeenAt: "2026-09-03T00:00:00Z",
    now: new Date("2026-09-03T00:00:00Z"),
  });

  assertEquals(result.parts.semantic, 0.5);
  assertEquals(result.parts.role, 0.5);
  assertEquals(result.parts.city, 0.5);
  assertEquals(result.parts.workMode, 0.5);
});

Deno.test("ranking follows v1 weights and caps feedback", () => {
  const taxonomy = [
    {
      kind: "role" as const,
      id: "software_engineer",
      label_zh: "軟體工程師",
      label_en: "Software Engineer",
      aliases: ["軟體工程師"],
    },
    {
      kind: "skill" as const,
      id: "python",
      label_zh: "Python",
      label_en: "Python",
      aliases: ["Python"],
    },
    {
      kind: "skill" as const,
      id: "sql",
      label_zh: "SQL",
      label_en: "SQL",
      aliases: ["SQL"],
    },
    {
      kind: "skill" as const,
      id: "git",
      label_zh: "Git",
      label_en: "Git",
      aliases: ["Git"],
    },
    {
      kind: "industry" as const,
      id: "technology_software",
      label_zh: "科技／軟體",
      label_en: "Technology",
      aliases: ["科技／軟體"],
    },
    {
      kind: "city" as const,
      id: "taipei_city",
      label_zh: "台北市",
      label_en: "Taipei",
      aliases: ["台北市"],
    },
  ];
  const profile = canonicalizeProfile({
    current_title: "工程師",
    experience_range: "three_to_five",
    current_city: "台北市",
    core_skills: ["Python", "SQL", "Git"],
    target_roles: ["軟體工程師"],
    preferred_cities: ["台北市"],
    preferred_industries: ["科技／軟體"],
    preferred_work_mode: "remote_first",
  }, taxonomy);
  const result = scoreCandidate({
    semanticSimilarity: 1,
    profile,
    feature,
    postedAt: "2026-09-03T00:00:00Z",
    firstSeenAt: "2026-09-03T00:00:00Z",
    now: new Date("2026-09-03T00:00:00Z"),
    feedbackAdjustment: 9,
  });

  assert(Math.abs(result.score - 1.05) < 0.000001, "unexpected weighted score");
});

Deno.test("reason-specific hidden penalty and saved bonus are bounded", () => {
  const result = feedbackAdjustment(
    "company-a",
    feature,
    [{ feature, companyId: "company-b" }],
    [{ feature, companyId: "company-a", reason: "wrong_company" }],
  );

  assertEquals(result, -0.03);
});

Deno.test("selection is stable and caps each company at two", () => {
  const candidates = Array.from({ length: 15 }, (_, index) => ({
    value: index,
    jobId: `job-${index.toString().padStart(2, "0")}`,
    companyId: index < 7 ? "one-company" : `company-${index}`,
    score: 1 - index / 100,
    freshness: index / 15,
  }));
  const first = selectRecommendations(candidates, {
    explorationSeed: "user:2026-09-03",
  });
  const second = selectRecommendations(candidates, {
    explorationSeed: "user:2026-09-03",
  });

  assertEquals(
    first.map((item) => item.jobId),
    second.map((item) => item.jobId),
  );
  assert(first.length === 10, "expected 10 recommendations");
  assert(
    first.filter((item) => item.companyId === "one-company").length <= 2,
    "company cap exceeded",
  );
});

Deno.test("cursor round-trips and rejects malformed input", () => {
  const cursor = { time: "2026-09-03T00:00:00Z", id: "job-1" };
  assertEquals(decodeCursor(encodeCursor(cursor)), cursor);
  assertThrows(() => decodeCursor("not-a-cursor"));
});

function assert(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

function assertThrows(operation: () => unknown): void {
  try {
    operation();
  } catch {
    return;
  }
  throw new Error("Expected operation to throw");
}

Deno.test("quick profile excludes missing axes instead of penalizing missing skills", () => {
  const profile = canonicalizeProfile({ current_title: null, current_city: null,
    experience_range: null, core_skills: [], target_roles: ["Engineer"],
    preferred_cities: ["不限地點"], preferred_industries: [], preferred_work_mode: null,
  }, [{kind: "role", id: "software_engineer", label_en: "Engineer", label_zh: "工程師", aliases: []}]);
  const input = {profile, feature, semanticSimilarity: .8, postedAt: null,
    firstSeenAt: "2026-10-09T00:00:00Z", now: new Date("2026-10-09T00:00:00Z")};
  const result = scoreCandidate(input);
  const expected = (.8 * .4 + 1 * .2 + 1 * .02) / .62;
  if (Math.abs(result.score - expected) > 1e-10) throw new Error("Missing axes changed score");
  assertEquals(compareSkills(profile, feature, []), null);
  assertEquals(profile.experienceYears, null);
  assertEquals(scoreCandidate({...input, feature: {...feature, city_ids: ["elsewhere"], min_experience_years: 20, skill_ids: ["unrelated"]}}).score, result.score);
});

Deno.test("sparse recommendation reasons include only supported roles and cities", () => {
  const profile = canonicalizeProfile({ current_title: null, current_city: null,
    experience_range: null, core_skills: [], target_roles: [],
    preferred_cities: ["不限地點"], preferred_industries: [], preferred_work_mode: null,
  }, []);
  assertEquals(recommendationReasons(profile, feature, [], 1), []);
});
