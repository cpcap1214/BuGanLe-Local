import { normalizeCvBackground } from "./cv_background.ts";
import { normalizeEvidence } from "./match_contract.ts";
import { CvParserError } from "./cv_parser.ts";

const base = {
  id: "1",
  kind: "education",
  title: "Student",
  description: "Original CV content",
  start_month: "2024-09",
  end_month: "2028-06",
  ongoing: true,
  skills: [],
  degree: "bachelor",
  major: null,
  graduation_month: null,
  student_status: "studying",
  origin: "cv",
};
function equal(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) {
    throw new Error("Unexpected result");
  }
}
Deno.test("current education keeps expected graduation without an experience end", () => {
  const result = normalizeCvBackground([base]);
  equal(result.entries[0].end_month, null);
  equal(result.entries[0].graduation_month, "2028-06");
  equal(result.entries[0].student_status, "studying");
  equal(result.entries[0].description, base.description);
  equal(result.warnings.length, 1);
});
Deno.test("ongoing work clears its end without inventing a graduation", () => {
  const result = normalizeCvBackground([{
    ...base,
    kind: "work",
    student_status: null,
  }]);
  equal(result.entries[0].end_month, null);
  equal(result.entries[0].graduation_month, null);
});
Deno.test("incomplete and reversed dates require review, not fabricated months", () => {
  for (
    const dates of [
      { start_month: "2024", end_month: "Present", graduation_month: "2028" },
      { start_month: "2028-06", end_month: "2024-09" },
    ]
  ) {
    const result = normalizeCvBackground([{
      ...base,
      ongoing: false,
      ...dates,
    }]);
    equal(result.entries[0].start_month, null);
    equal(result.entries[0].end_month, null);
    equal(result.entries[0].description, base.description);
    equal(result.warnings.length, 1);
  }
});
Deno.test("valid dates and records are preserved without warnings", () => {
  const entry = { ...base, ongoing: false };
  const result = normalizeCvBackground([entry]);
  for (const [key, value] of Object.entries(entry)) {
    equal(result.entries[0][key as keyof typeof entry], value);
  }
  equal(result.warnings, []);
});
Deno.test("invalid structure remains an AI output error", () => {
  for (const input of [null, [{ ...base, title: "" }], [base, base]]) {
    let caught = false;
    try {
      normalizeCvBackground(input);
    } catch (error) {
      caught = error instanceof CvParserError &&
        error.code === "ai_invalid_output";
    }
    equal(caught, true);
  }
});
Deno.test("manual evidence validation still rejects contradictory dates", () => {
  let caught = false;
  try {
    normalizeEvidence({ entries: [base], confirmations: [] });
  } catch {
    caught = true;
  }
  equal(caught, true);
});
