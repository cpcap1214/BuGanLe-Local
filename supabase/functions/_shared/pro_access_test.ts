import { assertEquals, assertRejects, assertThrows } from "jsr:@std/assert@1";
import {
  activePro,
  PRO_ENTITLEMENT,
  ProAccessUnavailable,
  ULTRA_ENTITLEMENT,
  redactSkillMatch,
  verifyPro,
} from "./pro_access.ts";
import { skillMatchResponse } from "./job_skill_match.ts";

const now = Date.parse("2026-09-05T00:00:00Z");
function customer(expires: string | null = "2026-10-01T00:00:00Z", extra = {}) {
  return {
    subscriber: {
      entitlements: {
        [PRO_ENTITLEMENT]: {
          expires_date: expires,
          product_identifier: "monthly",
          grace_period_expires_date: null,
          ...extra,
        },
      },
      subscriptions: {
        monthly: {
          is_sandbox: false,
          unsubscribe_detected_at: "2026-09-01T00:00:00Z",
        },
      },
    },
  };
}
Deno.test("paid time remains Pro after cancellation; expiration and grace are honored", () => {
  assertEquals(activePro(customer(), now), true);
  assertEquals(activePro(customer("2026-09-05T00:00:00Z"), now), false);
  assertEquals(
    activePro(
      customer("2026-09-01T00:00:00Z", {
        grace_period_expires_date: "2026-09-06T00:00:00Z",
      }),
      now,
    ),
    true,
  );
  assertEquals(activePro(customer(null), now), true);
  assertEquals(activePro({ subscriber: { entitlements: {} } }, now), false);
});
Deno.test("Ultra-only subscribers get Pro features; Pro alone is not Ultra", () => {
  const ultra = { subscriber: { entitlements: {
    [ULTRA_ENTITLEMENT]: { expires_date: "2026-10-01T00:00:00Z", grace_period_expires_date: null },
  } } };
  assertEquals(activePro(ultra, now), true);
  assertEquals(activePro(ultra, now, ULTRA_ENTITLEMENT), true);
  assertEquals(activePro(customer(), now, ULTRA_ENTITLEMENT), false);
});
Deno.test("Test Store entitlements match the existing SDK Pro contract", () => {
  const data = customer();
  data.subscriber.subscriptions.monthly.is_sandbox = true;
  assertEquals(activePro(data, now), true);
});
Deno.test("malformed entitlement cannot grant access", () => {
  assertThrows(() => activePro(customer("invalid"), now), ProAccessUnavailable);
  assertThrows(() => activePro({}, now), ProAccessUnavailable);
});
Deno.test("verification uses the authenticated ID and treats upstream errors as unavailable", async () => {
  const fetcher: typeof fetch = async (url, init) => {
    assertEquals(
      String(url),
      "https://api.revenuecat.com/v1/subscribers/user%2Fone",
    );
    assertEquals(
      new Headers(init?.headers).get("Authorization"),
      "Bearer secret",
    );
    return Response.json(customer());
  };
  assertEquals(
    await verifyPro("user/one", { apiKey: "secret", fetcher, now }),
    true,
  );
  for (const status of [401, 429, 500]) {
    await assertRejects(
      () =>
        verifyPro("user", {
          apiKey: "secret",
          fetcher: async () => new Response(null, { status }),
        }),
      ProAccessUnavailable,
    );
  }
  await assertRejects(
    () =>
      verifyPro("user", {
        apiKey: "secret",
        fetcher: async () => {
          throw new Error("timeout");
        },
      }),
    ProAccessUnavailable,
  );
});
Deno.test("redaction strips all private skill fields but preserves ranking and other reasons", () => {
  const item = {
    rank: 1,
    score: .8,
    job: { id: "job" },
    skill_match: { matched: 1 },
    reasons: [
      {
        code: "skills",
        message: "技能符合 Python",
        matched_values: ["Python"],
      },
      { code: "role", message: "職務符合", matched_values: ["engineer"] },
    ],
  };
  assertEquals(redactSkillMatch(item, false), {
    rank: 1,
    score: .8,
    job: { id: "job" },
    reasons: [item.reasons[1]],
  });
  assertEquals(redactSkillMatch(item, true), item);
});
const request = (query = "job_id=job") =>
  new Request(`https://example.com/job-skill-match?${query}`);
Deno.test("API authenticates and authorizes before reading private data", async () => {
  const admin = {
    from() {
      throw new Error("must not query");
    },
  };
  assertEquals(
    (await skillMatchResponse(request(), undefined, admin)).status,
    401,
  );
  assertEquals(
    (await skillMatchResponse(request(), "user", admin, async () => false))
      .status,
    403,
  );
  assertEquals(
    (await skillMatchResponse(request(), "user", admin, async () => {
      throw new Error();
    })).status,
    503,
  );
  for (
    const query of [
      "job_id=job&user_id=other",
      "job_id=job&isPro=true",
      "",
      "job_id=a&job_id=b",
    ]
  ) {
    assertEquals(
      (await skillMatchResponse(
        request(query),
        "user",
        admin,
        async () => true,
      )).status,
      400,
    );
  }
});
function db(feature: unknown) {
  const data: Record<string, unknown> = {
    career_profiles: {
      core_skills: ["Python"],
      target_roles: [],
      preferred_cities: [],
      preferred_industries: [],
    },
    job_features: feature,
    recommendation_config: { taxonomy_version: "v1" },
    jobs: { id: "job" },
    recommendation_taxonomy: [{
      kind: "skill",
      id: "python",
      label_zh: "Python",
      label_en: "Python",
      aliases: [],
    }],
  };
  return {
    from(table: string) {
      return {
        in() {
          return this;
        },
        select() {
          return this;
        },
        eq(column: string, value: string) {
          if (table === "career_profiles") {
            assertEquals(column, "user_id");
            assertEquals(value, "user");
          }
          return this;
        },
        maybeSingle() {
          return Promise.resolve({ data: data[table], error: null });
        },
        single() {
          return this.maybeSingle();
        },
        then(resolve: (value: unknown) => unknown) {
          return Promise.resolve({ data: data[table], error: null }).then(
            resolve,
          );
        },
      };
    },
  };
}
Deno.test("Pro API reuses skill normalization, and distinguishes missing data", async () => {
  const response = await skillMatchResponse(
    request(),
    "user",
    db({ skill_ids: ["python", "sql"] }),
    async (id) => {
      assertEquals(id, "user");
      return true;
    },
  );
  assertEquals(response.status, 200);
  assertEquals(await response.json(), {
    skill_match: {
      matched: 1,
      total: 2,
      score: .5,
      matched_skills: ["Python"],
      missing_skills: ["sql"],
    },
  });
  assertEquals(response.headers.get("cache-control"), "no-store");
  const missing = await skillMatchResponse(
    request(),
    "user",
    db(null),
    async () => true,
  );
  assertEquals(await missing.json(), { skill_match: null });
});

Deno.test("free preview exposes real counts and one label without hidden skill lists", async () => {
  let checks = 0;
  const response = await skillMatchResponse(
    request("job_id=job&preview=true"),
    "user",
    db({ skill_ids: ["python", "sql", "aws"] }),
    async () => {
      checks++;
      return false;
    },
  );
  assertEquals(checks, 0);
  assertEquals(response.status, 200);
  assertEquals(await response.json(), {
    skill_preview: { matched_skill: "Python", has_skill_data: true, matched: 1, total: 3 },
  });
  const missing = await skillMatchResponse(
    request("job_id=job&preview=true"),
    "user",
    db(null),
  );
  assertEquals(await missing.json(), {
    skill_preview: { matched_skill: null, has_skill_data: false, matched: 0, total: 0 },
  });
  const unmatched = await skillMatchResponse(
    request("job_id=job&preview=true"),
    "user",
    db({ skill_ids: ["aws"] }),
  );
  assertEquals(await unmatched.json(), {
    skill_preview: { matched_skill: null, has_skill_data: true, matched: 0, total: 1 },
  });
  assertEquals(
    (await skillMatchResponse(
      request("job_id=job&preview=true"),
      undefined,
      db(null),
    )).status,
    401,
  );
  for (
    const query of [
      "job_id=job&preview=false",
      "job_id=job&preview=true&preview=true",
      "job_id=job&preview=true&user_id=other",
    ]
  ) {
    assertEquals(
      (await skillMatchResponse(request(query), "user", db(null))).status,
      400,
    );
  }
});

Deno.test("batch preview authenticates, limits input and never returns private fields", async () => {
  const post = (body: unknown) =>
    new Request("https://example.com/job-skill-match", {
      method: "POST",
      body: JSON.stringify(body),
    });
  const admin = db([{ job_id: "job", skill_ids: ["python", "sql"] }]);
  assertEquals(
    (await skillMatchResponse(post({ job_ids: ["job"] }), undefined, admin))
      .status,
    401,
  );
  for (
    const body of [{ job_ids: [] }, { job_ids: Array(31).fill("job") }, {
      job_ids: ["job"],
      isPro: true,
    }, { job_ids: ["job"], user_id: "other" }]
  ) {
    assertEquals(
      (await skillMatchResponse(post(body), "user", admin)).status,
      400,
    );
  }
  const response = await skillMatchResponse(
    post({ job_ids: ["job", "job", "missing"] }),
    "user",
    admin,
    async () => {
      throw new Error("must not verify Pro for preview");
    },
  );
  assertEquals(response.status, 200);
  assertEquals(await response.json(), {
    previews: {
      job: { matched_skill: "Python", has_skill_data: true },
      missing: { matched_skill: null, has_skill_data: false },
    },
  });
  assertEquals(
    (await skillMatchResponse(post({ job_ids: ["job"] }), "user", {
      from() {
        throw new Error("offline");
      },
    })).status,
    503,
  );
});
