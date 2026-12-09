import {
  Condition,
  Dimension,
  DIMENSIONS,
  EvidenceDocument,
  Proof,
  Relation,
  Requirement,
  Requirements,
  Verdict,
} from "./match_contract.ts";

export const WEIGHTS: Record<Dimension, number> = {
  skills: 40,
  experience: 25,
  education: 15,
  career: 10,
  preferences: 10,
};
export interface Profile {
  core_skills?: string[];
  target_roles?: string[];
  preferred_cities?: string[];
  preferred_industries?: string[];
  preferred_work_mode?: string;
  experience_range?: string;
  job_search?: Record<string, unknown>;
  canonical_job_type?: string;
}
export interface Assessment {
  requirement: Requirement;
  verdict: Verdict;
  value: number | null;
  evidence: Proof[];
  explanation: string;
  self_reported: boolean;
}
const norm = (s: string) => s.toLowerCase().replace(/[\s._-]/g, "");
const aliases: string[][] = [
  ["js", "javascript"],
  ["ts", "typescript"],
  ["gcp", "google cloud"],
  ["c++", "cpp"],
  ["cs", "computer science", "資訊工程"],
  ["information management", "資訊管理", "資管"],
  ["software engineer", "軟體工程師", "software developer"],
  ["product manager", "產品經理"],
  ["data analyst", "資料分析師"],
  ["taipei", "taipei city", "台北市", "臺北市"],
  ["hsinchu", "hsinchu city", "新竹市"],
];
function canonical(s: string): string {
  const n = norm(s);
  return norm(aliases.find((a) => a.some((x) => norm(x) === n))?.[0] ?? n);
}
function overlap(a: string[], b: string[]): boolean {
  return a.some((x) => b.some((y) => canonical(x) === canonical(y)));
}
const list = (v: unknown): string[] =>
  Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string")
    : typeof v === "string"
    ? [v]
    : [];
const yes = (ids: string[], explanation = "已填資料符合這項要求") => ({
  value: 1,
  ids,
  explanation,
});
const no = (ids: string[], explanation = "已填資料與這項要求不符") => ({
  value: 0,
  ids,
  explanation,
});
const unknown = (explanation = "目前資料不足，請補充確認") => ({
  value: null,
  ids: [] as string[],
  explanation,
});
type Check = ReturnType<typeof unknown> | ReturnType<typeof yes>;
export function evidenceProofs(
  profile: Profile,
  doc: EvidenceDocument,
): Proof[] {
  return [
    { id: "profile", text: JSON.stringify(profile) },
    ...doc.entries.map((e) => ({ id: e.id, text: JSON.stringify(e) })),
  ];
}
export function workMonths(
  doc: EvidenceDocument,
  fullTime: boolean,
  month: string,
): number | null {
  const periods = doc.entries.filter((e) =>
    e.kind === "work" || !fullTime && e.kind === "internship"
  );
  if (
    !periods.length ||
    periods.some((e) => !e.start_month || (!e.end_month && !e.ongoing))
  ) return null;
  const months = new Set<number>();
  const ordinal = (s: string) =>
    Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7)) - 1;
  for (const e of periods) {
    const end = Math.min(ordinal(e.end_month ?? month), ordinal(month));
    for (let m = ordinal(e.start_month!); m < end; m++) months.add(m);
  }
  return months.size;
}
const degrees: Record<string, number> = {
  high_school: 0,
  associate: 1,
  bachelor: 2,
  master: 3,
  doctorate: 4,
  "bachelor's": 2,
  "master's": 3,
  phd: 4,
  學士: 2,
  碩士: 3,
  博士: 4,
};
function check(
  c: Condition,
  p: Profile,
  d: EvidenceDocument,
  month: string,
): Check {
  const a = p.job_search ?? {};
  const values = c.values;
  const entries = d.entries;
  const profileMatch = (actual: unknown, negative = true): Check => {
    const have = list(actual);
    return !have.length
      ? unknown()
      : overlap(have, values)
      ? yes(["profile"])
      : negative
      ? no(["profile"])
      : unknown();
  };
  switch (c.kind) {
    case "skill": {
      const direct = entries.filter((e) => overlap(e.skills, values));
      if (direct.length) return yes(direct.map((e) => e.id));
      return profileMatch(p.core_skills, false);
    }
    case "years": {
      // Duration alone cannot establish years in a particular function.
      if (values.length) return unknown("請確認符合此職能要求的實際年資");
      const months = workMonths(d, c.full_time_only, month);
      if (months === null || c.minimum === null) {
        return unknown("請補充相關經歷與起訖年月");
      }
      const ids = entries.filter((e) =>
        e.kind === "work" || !c.full_time_only && e.kind === "internship"
      ).map((e) => e.id);
      return months >= c.minimum * 12
        ? yes(ids)
        : unknown("目前已記錄期間少於要求；請確認是否還有其他相關經歷");
    }
    case "student": {
      const actual = entries.filter((e) =>
        e.kind === "education" && e.student_status
      ).map((e) => e.student_status!);
      if (actual.includes("studying") && a.student_status === "not_studying") {
        return unknown("學歷與問卷的在學狀態不同，請確認");
      }
      return profileMatch(
        a.student_status ?? (actual.includes("studying") ? "studying" : null),
      );
    }
    case "graduation": {
      const studying = entries.filter((e) =>
        e.kind === "education" && e.student_status === "studying"
      );
      const dates = [
        ...new Set(
          (studying.length
            ? studying
            : entries.filter((e) => e.kind === "education")).filter((e) =>
              e.graduation_month
            ).map((e) => e.graduation_month!),
        ),
      ];
      if (
        dates.length && a.graduation_month &&
        !dates.includes(String(a.graduation_month))
      ) return unknown("學歷與問卷的畢業年月不同，請確認");
      const date = a.graduation_month ?? (dates.length === 1 ? dates[0] : null);
      if (typeof date !== "string") return unknown("請補充畢業年月");
      const year = Number(date.slice(0, 4));
      return (c.minimum === null || year >= c.minimum) &&
          (c.maximum === null || year <= c.maximum)
        ? yes([
          "profile",
          ...entries.filter((e) => e.kind === "education").map((e) => e.id),
        ])
        : no(["profile"], "畢業年份不在職缺要求範圍內");
    }
    case "studying_degree": {
      const current = entries.filter((e) =>
        e.kind === "education" && e.student_status === "studying" && e.degree
      );
      const actual = current.map((e) => e.degree!);
      if (
        actual.length && a.studying_degree &&
        !actual.includes(String(a.studying_degree))
      ) return unknown("攻讀學位與問卷不同，請確認");
      const candidate = list(a.studying_degree ?? actual);
      return !candidate.length
        ? unknown("請補充正在攻讀的學位")
        : overlap(candidate, values)
        ? yes(["profile", ...current.map((e) => e.id)])
        : no(["profile"], "攻讀學位與職缺要求不同");
    }
    case "degree": {
      const complete = entries.filter((e) =>
        e.kind === "education" && e.student_status === "not_studying"
      );
      const ranks = complete.map((e) => degrees[e.degree ?? ""]).filter((x) =>
        x != null
      );
      const profileRank = degrees[String(a.highest_education)];
      if (
        ranks.length && profileRank != null &&
        Math.max(...ranks) > profileRank
      ) return unknown("已完成學歷與問卷不同，請確認");
      const rank = profileRank ??
        (ranks.length ? Math.max(...ranks) : undefined);
      const wanted = values.map((x) => degrees[x]).filter((x) => x != null);
      if (rank == null || !wanted.length) {
        return unknown("請確認已取得的學位；攻讀中的學位不視為已取得");
      }
      return rank >= Math.min(...wanted)
        ? yes(["profile", ...complete.map((e) => e.id)])
        : no(["profile"]);
    }
    case "field": {
      const fields = [
        ...list(a.education_fields),
        ...entries.filter((e) => e.kind === "education" && e.major).map((e) =>
          e.major!
        ),
      ];
      if (!fields.length) return unknown("請補充科系或相關課程");
      const related = values.some((v) => /related|相關/i.test(v)) &&
        fields.some((f) =>
          [
            "cs",
            "information management",
            "software engineering",
            "electrical engineering",
          ].some((v) => canonical(v) === canonical(f))
        );
      return overlap(fields, values) ||
          related && values.some((v) => /computer|software|資訊|cs/i.test(v))
        ? yes([
          "profile",
          ...entries.filter((e) => e.kind === "education").map((e) => e.id),
        ], "科系符合要求或列出的相關領域")
        : unknown("科系相關程度需要進一步確認");
    }
    case "role": {
      const family = (s: string): string | null =>
        /software (?:engineer|developer)|backend|frontend|full.?stack|軟體工程|前端|後端/i
            .test(s)
          ? "software"
          : /product manager|產品經理/i.test(s)
          ? "product"
          : /data analyst|資料分析師/i.test(s)
          ? "data"
          : /accounting|accountant|會計/i.test(s)
          ? "accounting"
          : /human resources|recruit|talent acquisition|人力資源|招募/i.test(s)
          ? "hr"
          : /operations|營運管理/i.test(s)
          ? "operations"
          : /sales|業務/i.test(s)
          ? "sales"
          : /marketing|行銷/i.test(s)
          ? "marketing"
          : /project manager|program manag|專案經理/i.test(s)
          ? "project"
          : null;
      if (!p.target_roles?.length) return unknown();
      if (
        overlap(p.target_roles, values) ||
        p.target_roles.some((r) =>
          family(r) !== null && values.some((v) => family(r) === family(v))
        )
      ) return yes(["profile"]);
      return p.target_roles.every((r) => family(r) !== null) &&
          values.every((v) => family(v) !== null)
        ? no(["profile"], "職缺方向與目前設定的理想職務不同")
        : unknown("請確認這份職缺是否屬於你的理想方向");
    }
    case "city":
      return list(p.preferred_cities).includes("不限地點")
        ? yes(["profile"])
        : profileMatch(p.preferred_cities);
    case "industry":
      return profileMatch(p.preferred_industries);
    case "work_mode":
      return p.preferred_work_mode === "any" ? yes(["profile"]) : profileMatch(
        p.preferred_work_mode === "remote_first"
          ? "remote"
          : p.preferred_work_mode,
      );
    case "employment": {
      if (p.canonical_job_type !== undefined) {
        const wanted = Array.isArray(a.job_types) ? a.job_types : [];
        if (!wanted.length || p.canonical_job_type === "unknown") return unknown();
        const kind = p.canonical_job_type === "regular" ? "full_time" : p.canonical_job_type;
        return wanted.includes(kind) ? yes(["profile"]) : no(["profile"]);
      }
      return profileMatch(a.job_types);
    }
    default:
      return unknown();
  }
}
function groupCheck(
  r: Requirement,
  p: Profile,
  d: EvidenceDocument,
  month: string,
): Check {
  const alternatives = r.alternatives.map((a) => {
    const cs = a.conditions.map((c) => check(c, p, d, month));
    if (cs.some((c) => c.value === 0)) return no(cs.flatMap((c) => c.ids));
    if (cs.some((c) => c.value === null)) {
      return unknown(cs.find((c) => c.value === null)!.explanation);
    }
    return yes(cs.flatMap((c) => c.ids));
  });
  return alternatives.find((c) => c.value === 1) ??
    alternatives.find((c) => c.value === null) ?? alternatives[0];
}
export function scoreMatch(
  jobId: string,
  requirements: Requirements,
  p: Profile,
  d: EvidenceDocument,
  relations: Relation[],
  month: string,
) {
  const proofs = evidenceProofs(p, d);
  const assessments: Assessment[] = requirements.requirements.map((r) => {
    let result = groupCheck(r, p, d, month);
    let self = false;
    const confirmation = d.confirmations.find((c) =>
      c.job_id === jobId && c.requirement_key === r.id
    );
    if (confirmation) {
      self = true;
      result = confirmation.answer === "yes"
        ? yes([], "自行填寫：" + (confirmation.note || "已確認具備"))
        : confirmation.answer === "no"
        ? no([], "自行填寫：" + (confirmation.note || "已確認尚未具備"))
        : unknown("你將這項要求標為不確定");
    } else if (
      result.value === null && !r.hard &&
      r.alternatives.every((a) =>
        a.conditions.every((c) =>
          ["skill", "capability", "field"].includes(c.kind)
        )
      )
    ) {
      const relation = relations.find((x) => x.requirement_id === r.id);
      const referenced = relation?.evidence_ids.filter((id) =>
        proofs.some((p) =>
          p.id === id
        )
      ) ?? [];
      if (
        relation && relation.verdict !== "unknown" && referenced.length &&
        relation.evidence_ids.length === referenced.length
      ) {
        result = {
          value: relation.verdict === "direct" ? 1 : 0.5,
          ids: referenced,
          explanation: relation.explanation,
        };
      }
    }
    return {
      requirement: r,
      value: result.value,
      verdict: result.value === null
        ? "unknown"
        : result.value === 1
        ? "matched"
        : result.value === 0
        ? "not_met"
        : "partial",
      evidence: proofs.filter((p) => result.ids.includes(p.id)),
      explanation: result.explanation,
      self_reported: self,
    };
  });
  const dimensions = DIMENSIONS.map((id) => {
    const items = assessments.filter((a) => a.requirement.dimension === id);
    const incomplete = !requirements.complete ||
      items.some((a) => a.value === null);
    const denominator = items.reduce(
      (sum, a) => sum + (a.requirement.priority === "required" ? 3 : 1),
      0,
    );
    return {
      id,
      weight: WEIGHTS[id],
      score: !items.length || incomplete
        ? null
        : 100 * items.reduce((sum, a) =>
          sum + a.value! * (a.requirement.priority === "required" ? 3 : 1), 0) /
          denominator,
      status: !requirements.complete
        ? "unknown"
        : !items.length
        ? "not_applicable"
        : incomplete
        ? "unknown"
        : "assessed",
    };
  });
  const applicable = dimensions.filter((d) => d.status !== "not_applicable");
  const canScore = requirements.complete && applicable.length > 0 &&
    applicable.every((d) => d.score !== null) &&
    dimensions.some((d) =>
      ["skills", "experience"].includes(d.id) && d.score !== null
    );
  let total = canScore
    ? Math.round(
      applicable.reduce((sum, d) => sum + d.score! * d.weight, 0) /
        applicable.reduce((s, d) => s + d.weight, 0),
    )
    : null;
  const careerMismatch = dimensions.some((d) =>
    d.id === "career" && d.score === 0
  );
  if (total !== null && careerMismatch) total = Math.min(total, 59);
  const hard = assessments.filter((a) => a.requirement.hard);
  const eligibility = hard.some((a) => a.verdict === "not_met")
    ? "not_met"
    : hard.some((a) => a.verdict !== "matched") || !requirements.complete
    ? "unknown"
    : hard.length
    ? "met"
    : "not_stated";
  const mandatoryPreference = assessments.some((x) =>
    x.verdict === "not_met" && x.requirement.dimension === "preferences" &&
    x.requirement.alternatives.some((a) =>
      a.conditions.some((c) =>
        c.kind === "city" && p.job_search?.city_requirement === "required" ||
        c.kind === "work_mode" &&
          p.job_search?.work_mode_requirement === "required"
      )
    )
  );
  const requiredGap = assessments.some((a) =>
    a.requirement.priority === "required" &&
    !["career", "preferences"].includes(a.requirement.dimension) &&
    a.verdict !== "matched"
  );
  const recommendation = eligibility === "not_met"
    ? "requirements_not_met"
    : mandatoryPreference
    ? "preference_conflict"
    : total === null || eligibility === "unknown"
    ? "needs_confirmation"
    : total >= 75 && !requiredGap
    ? "apply"
    : total >= 40
    ? "worth_trying"
    : "low_priority";
  const grade = total === null
    ? null
    : total >= 90
    ? "excellent"
    : total >= 75
    ? "strong"
    : total >= 60
    ? "possible"
    : total >= 40
    ? "stretch"
    : "low";
  return {
    score: total,
    grade,
    eligibility,
    recommendation,
    career_capped: careerMismatch && total !== null,
    dimensions: dimensions.map((d) => ({
      ...d,
      score: d.score === null ? null : Math.round(d.score),
    })),
    assessments,
    why: assessments.filter((a) =>
      a.verdict === "matched" || a.verdict === "partial"
    ).slice(0, 5).map((a) => a.requirement.id),
  };
}
