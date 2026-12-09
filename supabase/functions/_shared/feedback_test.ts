import {
  assertEquals,
  assertThrows,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import { isUnchangedFeedback, validateFeedback } from "./feedback.ts";

Deno.test("feedback rejects client-supplied user ids", () => {
  assertThrows(
    () =>
      validateFeedback({
        user_id: "someone-else",
        job_id: "job-1",
        action: "save",
      }),
    TypeError,
    "user_id is not accepted",
  );
});

Deno.test("hide requires a reason and request ids must be UUIDs", () => {
  assertThrows(
    () => validateFeedback({ job_id: "job-1", action: "hide" }),
    TypeError,
    "hide_reason is required",
  );
  assertThrows(
    () =>
      validateFeedback({
        job_id: "job-1",
        action: "save",
        request_id: "fallback-latest",
      }),
    TypeError,
    "request_id must be a UUID",
  );
});

Deno.test("preference state retries are idempotent", () => {
  assertEquals(
    isUnchangedFeedback(
      { state: "saved", reason_code: null },
      "save",
      null,
    ),
    true,
  );
  assertEquals(
    isUnchangedFeedback(
      { state: "hidden", reason_code: "wrong_role" },
      "hide",
      "wrong_role",
    ),
    true,
  );
  assertEquals(
    isUnchangedFeedback(
      { state: "hidden", reason_code: "wrong_role" },
      "hide",
      "wrong_skills",
    ),
    false,
  );
});
