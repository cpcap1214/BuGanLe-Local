const actions = new Set([
  "detail_opened",
  "apply_clicked",
  "save",
  "unsave",
  "hide",
  "unhide",
]);
const hideReasons = new Set([
  "wrong_role",
  "wrong_skills",
  "wrong_location",
  "wrong_seniority",
  "wrong_company",
  "other",
]);
const sections = new Set(["recommended", "latest", "saved", "hidden"]);
const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const nilUuid = "00000000-0000-0000-0000-000000000000";

export interface FeedbackRequest {
  job_id?: unknown;
  action?: unknown;
  hide_reason?: unknown;
  request_id?: unknown;
  section?: unknown;
  rank?: unknown;
  score?: unknown;
  algorithm_version?: unknown;
  user_id?: unknown;
}

export function validateFeedback(body: FeedbackRequest) {
  if (body.user_id !== undefined) {
    throw new TypeError("user_id is not accepted");
  }
  if (typeof body.job_id !== "string" || !body.job_id.trim()) {
    throw new TypeError("job_id is required");
  }
  if (typeof body.action !== "string" || !actions.has(body.action)) {
    throw new TypeError("Invalid action");
  }
  if (body.action === "hide") {
    if (
      typeof body.hide_reason !== "string" || !hideReasons.has(body.hide_reason)
    ) {
      throw new TypeError("hide_reason is required for hide");
    }
  } else if (body.hide_reason != null) {
    throw new TypeError("hide_reason is only valid for hide");
  }
  if (
    body.section != null &&
    (typeof body.section !== "string" || !sections.has(body.section))
  ) {
    throw new TypeError("Invalid section");
  }
  if (
    body.rank != null &&
    (!Number.isInteger(body.rank) || (body.rank as number) <= 0)
  ) {
    throw new TypeError("rank must be a positive integer");
  }
  if (
    body.score != null &&
    (typeof body.score !== "number" || !Number.isFinite(body.score))
  ) {
    throw new TypeError("score must be a finite number");
  }
  for (
    const [name, value] of [
      ["request_id", body.request_id],
      ["algorithm_version", body.algorithm_version],
    ] as const
  ) {
    if (value != null && (typeof value !== "string" || !value.trim())) {
      throw new TypeError(`${name} must be a non-empty string`);
    }
  }
  if (
    body.request_id != null && body.request_id !== nilUuid &&
    !uuidPattern.test(body.request_id as string)
  ) {
    throw new TypeError("request_id must be a UUID");
  }
  return {
    jobId: body.job_id,
    action: body.action,
    hideReason: body.action === "hide" ? body.hide_reason as string : null,
    requestId: body.request_id as string | null ?? null,
    section: body.section as string | null ?? null,
    rank: body.rank as number | null ?? null,
    score: body.score as number | null ?? null,
    algorithmVersion: body.algorithm_version as string | null ?? null,
  };
}

export function isUnchangedFeedback(
  current: { state: "saved" | "hidden"; reason_code: string | null } | null,
  action: string,
  hideReason: string | null,
): boolean {
  return (action === "save" && current?.state === "saved") ||
    (action === "hide" && current?.state === "hidden" &&
      current.reason_code === hideReason) ||
    (action === "unsave" && current?.state !== "saved") ||
    (action === "unhide" && current?.state !== "hidden");
}
