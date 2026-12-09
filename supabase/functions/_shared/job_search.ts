import type { CanonicalProfile, JobFeatureRow } from "./recommendation.ts";

export type JobSearchAnswers = Record<string, string | string[]>;

// The database validates answers against the same versioned question catalog.
export function searchAnswers(value: unknown): JobSearchAnswers {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([, answer]) =>
      typeof answer === "string" ||
      (Array.isArray(answer) && answer.every((v) => typeof v === "string"))
    ).map((
      [key, answer],
    ) => [key, Array.isArray(answer) ? [...answer].sort() : answer]),
  );
}

export function searchDocument(answers: JobSearchAnswers): string {
  // Dates and availability are evaluated as constraints, not semantic skills.
  return [
    "job_types",
    "highest_education",
    "student_status",
    "studying_degree",
    "education_fields",
    "related_internship",
    "related_projects",
    "career_change",
    "related_experience",
    "english_abilities",
    "career_track",
  ].filter((key) => answers[key] != null)
    .map((key) => `${key}: ${JSON.stringify(answers[key])}`).join("\n");
}

export type EmploymentKind = "full_time" | "internship" | "other" | null;

export function employmentKind(
  payload: Record<string, unknown>,
): EmploymentKind {
  // Canonical DB classification is the only source of truth. Preserve the
  // legacy preference value full_time at this boundary only.
  if (payload.job_type === "regular") return "full_time";
  if (payload.job_type === "internship") return "internship";
  if (payload.job_type === "other") return "other";
  return null;
}

export interface SearchFit {
  eligible: boolean;
  adjustment: number;
  conflicts: string[];
}

/** Canonical job types are strict when a type is selected. Other unknown
 * source requirements remain eligible. Education affects ordering and accepts equivalent experience. */
export function assessSearchFit(
  profile: CanonicalProfile,
  feature: JobFeatureRow,
  payload: Record<string, unknown>,
  now: Date,
): SearchFit {
  const a = profile.jobSearch ?? {};
  const answer = (key: string) =>
    typeof a[key] === "string" ? a[key] as string : null;
  const list = (key: string): string[] =>
    Array.isArray(a[key]) ? a[key] as string[] : [];
  const conflicts: string[] = [];
  let adjustment = 0;
  const kind = employmentKind(payload);
  const wanted = list("job_types");
  if (wanted.length && !wanted.includes(kind ?? "unknown")) {
    conflicts.push("job_type");
  }
  if (wanted.includes(kind ?? "")) adjustment += 0.025;

  const remote = payload.work_mode === "remote";
  const hasSourceCity = Array.isArray(payload.locations) &&
    payload.locations.some(
      (location) =>
        location && typeof location.city === "string" && location.city.trim(),
    );
  if (
    !remote && hasSourceCity && answer("city_requirement") === "required" &&
    profile.cityIds.length &&
    feature.city_ids.length &&
    !profile.cityIds.some((id) => feature.city_ids.includes(id))
  ) {
    conflicts.push("city");
  }
  const workMode =
    ["remote", "onsite", "hybrid"].includes(String(payload.work_mode))
      ? String(payload.work_mode)
      : null;
  if (
    answer("work_mode_requirement") === "required" && profile.workMode &&
    workMode && profile.workMode !== workMode
  ) conflicts.push("work_mode");

  const qualifications = payload.qualifications as
    | { minimum?: unknown }
    | undefined;
  const minimum = Array.isArray(qualifications?.minimum)
    ? qualifications.minimum.filter((v): v is string => typeof v === "string")
    : [];
  // Do not turn a preferred qualification, a negated requirement or an
  // equivalent-experience alternative into a compulsory qualification.
  const required = minimum.filter((text) =>
    !/preferred|nice.to.have|加分|尤佳|優先|不限|不要求|not required|no .{0,25}required/i
      .test(text)
  );
  const text = required.join("\n");
  const description = String(payload.description ?? "");
  const title = String(payload.title ?? "");
  const educationRank: Record<string, number> = {
    high_school: 0,
    associate: 1,
    bachelor: 2,
    master: 3,
    doctorate: 4,
  };
  const degreeRequirements = required.filter((line) =>
    !/equivalent|or.{0,30}experience|同等|經驗.{0,8}替代|pursuing|enrolled|在學|攻讀/i
      .test(line)
  ).map((line) => {
    const ranks: number[] = [];
    if (/\b(?:bachelor['’]?s?|b\.?s\.?|b\.?a\.?)\b|學士|大學/i.test(line)) {
      ranks.push(2);
    }
    if (/\b(?:master['’]?s?|m\.?s\.?)\b|碩士/i.test(line)) ranks.push(3);
    if (/\b(?:ph\.?d\.?|doctorate)\b|博士/i.test(line)) ranks.push(4);
    return ranks.length ? Math.min(...ranks) : null;
  }).filter((rank): rank is number => rank !== null);
  let degree = educationRank[answer("highest_education") ?? ""];
  const start = kind === "internship"
    ? answer("internship_start")
    : kind === "full_time"
    ? answer("full_time_start")
    : null;
  const graduation = answer("graduation_month");
  if (
    kind === "full_time" && answer("student_status") === "studying" &&
    isMonth(start) && isMonth(graduation) && graduation <= start
  ) {
    const studyingRank = educationRank[answer("studying_degree") ?? ""];
    if (studyingRank != null) {
      degree = Math.max(degree ?? studyingRank, studyingRank);
    }
  }
  if (degree != null && degreeRequirements.length) {
    adjustment += degree >= Math.max(...degreeRequirements) ? 0.025 : -0.15;
  }

  if (kind === "internship") {
    if (
      answer("student_status") === "not_studying" &&
      required.some((line) =>
        /currently enrolled|must be enrolled|在學學生|須具.{0,5}在學|需具.{0,5}在學/i
          .test(line) &&
        !/or.{0,40}graduat|或.{0,12}(?:畢業|應屆)/i.test(line)
      )
    ) {
      conflicts.push("student_status");
    }
    const days = requiredMinimum(text, "days");
    const months = requiredMinimum(text, "months");
    if (
      days != null && answer("internship_days") != null &&
      Number(answer("internship_days")) < days
    ) conflicts.push("internship_days");
    if (
      months != null && answer("internship_months") != null &&
      Number(answer("internship_months")) < months &&
      answer("internship_months") !== "12"
    ) conflicts.push("internship_months");
    if (
      answer("internship_period") === "semester" &&
      /\bsummer\b|暑期/.test(title.toLowerCase())
    ) conflicts.push("internship_period");
    if (
      answer("internship_period") === "summer" &&
      /學期間|during.{0,10}semester/i.test(title)
    ) conflicts.push("internship_period");
  }

  // Match only labelled dates; do not mistake closing dates for start dates.
  const dateMatch = `${text}\n${description}`.match(
    /(?:start date|到職日期|開始日期)\s*[:：]\s*(20\d{2})[-/](0?[1-9]|1[0-2])(?:[-/]\d{1,2})?/i,
  );
  if (dateMatch && isMonth(start)) {
    const requiredStart = `${dateMatch[1]}-${dateMatch[2].padStart(2, "0")}`;
    if (
      requiredStart >= now.toISOString().slice(0, 7) && start > requiredStart
    ) conflicts.push("start_month");
  }
  if (
    answer("shifts") === "no" &&
    /(?:must|require[ds]?|ability to).{0,25}(?:rotating shifts|shift work)|須輪班|需輪班/i
      .test(text)
  ) conflicts.push("shifts");
  if (
    answer("nights") === "no" &&
    /(?:must|require[ds]?|ability to).{0,25}night shifts?|須.{0,4}夜班|需.{0,4}夜班/i
      .test(text)
  ) conflicts.push("nights");
  if (
    answer("travel") === "no" &&
    /(?:must|require[ds]?|ability to).{0,25}travel|travel.{0,15}required|須出差|需出差/i
      .test(text)
  ) conflicts.push("travel");
  if (
    answer("career_track") === "specialist" &&
    /manage a team|people management|direct reports|帶領團隊|人員管理/i.test(
      text,
    )
  ) adjustment -= 0.10;
  if (
    answer("career_change") === "yes" && answer("entry_level") === "yes" &&
    feature.seniority === "entry"
  ) adjustment += 0.025;
  return {
    eligible: conflicts.length === 0,
    adjustment: Math.max(-0.25, Math.min(0.075, adjustment)),
    conflicts,
  };
}

function isMonth(value: string | null): value is string {
  return value != null && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value);
}

function requiredMinimum(text: string, kind: "days" | "months"): number | null {
  const patterns = kind === "days"
    ? [
      /\b(?:at least|minimum(?: of)?)\s*(\d)\s*days?(?:\s+(?:per|a)|\s*\/)\s*week/i,
      /每[週周](?:至少|最少)\s*([1-7])\s*天/,
    ]
    : [
      /\b(?:at least|minimum(?: of)?)\s*(\d{1,2})\s*months?/i,
      /(?:至少|最少)\s*(\d{1,2})\s*個?月/,
    ];
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) return Number(match[1]);
  }
  return null;
}
