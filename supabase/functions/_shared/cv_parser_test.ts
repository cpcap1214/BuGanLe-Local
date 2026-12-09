import {
  CvParserError,
  encodePdfDataUrl,
  extractResponseText,
  MAX_CV_PDF_BYTES,
  normalizeAiCvPayload,
  readAndValidateCvFile,
} from "./cv_parser.ts";

Deno.test("accepts a PDF and encodes an inline file input", async () => {
  const file = new File(
    [new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31])],
    "resume.pdf",
    { type: "application/pdf" },
  );
  const bytes = await readAndValidateCvFile(file);
  assert(encodePdfDataUrl(bytes).startsWith("data:application/pdf;base64,"));
});

Deno.test("rejects an invalid PDF signature or MIME type", async () => {
  await assertRejects(() =>
    readAndValidateCvFile(
      new File(["hello"], "resume.pdf", { type: "application/pdf" }),
    )
  );
  await assertRejects(() =>
    readAndValidateCvFile(
      new File(["%PDF-1"], "resume.pdf", { type: "text/plain" }),
    )
  );
});

Deno.test("rejects a PDF larger than ten megabytes", async () => {
  const exactLimit = new Uint8Array(MAX_CV_PDF_BYTES);
  exactLimit.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
  await readAndValidateCvFile(
    new File([exactLimit], "resume.pdf", { type: "application/pdf" }),
  );

  const bytes = new Uint8Array(MAX_CV_PDF_BYTES + 1);
  bytes.set([0x25, 0x50, 0x44, 0x46, 0x2d]);
  await assertRejects(
    () =>
      readAndValidateCvFile(
        new File([bytes], "resume.pdf", { type: "application/pdf" }),
      ),
    "file_too_large",
  );
});

Deno.test("normalizes a CV draft and computes trustworthy field status", () => {
  const result = normalizeAiCvPayload({
    cv_readable: true,
    draft: {
      current_title: "  Backend   Engineer ",
      experience_range: "three_to_five",
      current_city: "台北市",
      core_skills: ["TypeScript", "SQL"],
      target_roles: ["軟體工程師"],
      preferred_industries: [],
    },
    warnings: ["未找到偏好產業"],
  });

  assertEquals(result.draft.current_title, "Backend Engineer");
  assertEquals(result.field_status.core_skills, "extracted");
  assertEquals(result.field_status.target_roles, "suggested");
  assertEquals(result.field_status.preferred_industries, "missing");
});

Deno.test("rejects unreadable or malformed AI output", () => {
  assertThrows(
    () => normalizeAiCvPayload({ cv_readable: false }),
    "cv_unreadable",
  );
  assertThrows(
    () =>
      normalizeAiCvPayload({
        cv_readable: true,
        draft: {
          current_title: null,
          experience_range: null,
          current_city: "Taipei",
          core_skills: [],
          target_roles: [],
          preferred_industries: [],
        },
        warnings: [],
      }),
    "ai_invalid_output",
  );
});

Deno.test("extracts structured text from a Responses API payload", () => {
  const text = extractResponseText({
    output: [{
      type: "message",
      content: [{ type: "output_text", text: '{"ok":true}' }],
    }],
  });
  assertEquals(text, '{"ok":true}');
});

function assert(condition: boolean): asserts condition {
  if (!condition) throw new Error("Assertion failed");
}

function assertEquals(actual: unknown, expected: unknown): void {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(
      `Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
    );
  }
}

function assertThrows(operation: () => unknown, code: string): void {
  try {
    operation();
  } catch (error) {
    if (error instanceof CvParserError && error.code === code) return;
    throw error;
  }
  throw new Error("Expected operation to throw");
}

async function assertRejects(
  operation: () => Promise<unknown>,
  code?: string,
): Promise<void> {
  try {
    await operation();
  } catch (error) {
    if (
      error instanceof CvParserError && (code == null || error.code === code)
    ) {
      return;
    }
    throw error;
  }
  throw new Error("Expected operation to reject");
}
