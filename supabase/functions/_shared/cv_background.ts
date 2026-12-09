import { CvParserError } from "./cv_parser.ts";
import {
  isRecord,
  MatchError,
  normalizeEvidence,
  validMonth,
} from "./match_contract.ts";

// AI drafts can contain expected end dates or incomplete dates. Keep the
// record for review without treating these as verified employment durations.
// Manual evidence writes still use the strict normalizeEvidence validator.
export function normalizeCvBackground(value: unknown) {
  if (!Array.isArray(value)) {
    throw new CvParserError("ai_invalid_output", "background_invalid_data");
  }
  let needsDateReview = false;
  const entries = value.map((raw) => {
    if (!isRecord(raw)) return raw;
    const entry = { ...raw };
    for (const field of ["start_month", "end_month", "graduation_month"]) {
      if (entry[field] != null && !validMonth(entry[field])) {
        entry[field] = null;
        needsDateReview = true;
      }
    }
    if (entry.ongoing === true && entry.end_month != null) {
      // Expected graduation belongs to education eligibility, not a completed
      // experience end date. Never turn a current student into a graduate.
      if (
        entry.kind === "education" && entry.student_status === "studying" &&
        entry.graduation_month == null
      ) {
        entry.graduation_month = entry.end_month;
      }
      entry.end_month = null;
      needsDateReview = true;
    }
    if (
      validMonth(entry.start_month) && validMonth(entry.end_month) &&
      entry.start_month > entry.end_month
    ) {
      entry.start_month = null;
      entry.end_month = null;
      needsDateReview = true;
    }
    return entry;
  });
  try {
    return {
      entries: normalizeEvidence({ entries, confirmations: [] }).entries,
      warnings: needsDateReview
        ? ["部分經歷日期不完整或需確認，請在套用前檢查。"]
        : [],
    };
  } catch (error) {
    if (error instanceof MatchError) {
      throw new CvParserError("ai_invalid_output", `background_${error.code}`);
    }
    throw error;
  }
}
