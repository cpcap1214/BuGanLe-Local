export const MAX_CV_PDF_BYTES = 10 * 1024 * 1024;

export type CvErrorCode =
  | "invalid_pdf"
  | "file_too_large"
  | "cv_unreadable"
  | "ai_unavailable"
  | "ai_invalid_output";

export class CvParserError extends Error {
  constructor(
    public readonly code: CvErrorCode,
    public readonly diagnostic?: string,
  ) {
    super(code);
    this.name = "CvParserError";
  }
}

export interface CvDraft {
  current_title: string | null;
  experience_range:
    | "zero_to_two"
    | "three_to_five"
    | "six_to_ten"
    | "more_than_ten"
    | null;
  current_city: string | null;
  core_skills: string[];
  target_roles: string[];
  preferred_industries: string[];
}

export interface CvParseResult {
  draft: CvDraft;
  field_status: Record<keyof CvDraft, "extracted" | "suggested" | "missing">;
  warnings: string[];
}

const EXPERIENCE_RANGES = new Set([
  "zero_to_two",
  "three_to_five",
  "six_to_ten",
  "more_than_ten",
]);

const TAIWAN_CITIES = new Set([
  "台北市",
  "新北市",
  "桃園市",
  "台中市",
  "台南市",
  "高雄市",
  "基隆市",
  "新竹市",
  "嘉義市",
  "新竹縣",
  "苗栗縣",
  "彰化縣",
  "南投縣",
  "雲林縣",
  "嘉義縣",
  "屏東縣",
  "宜蘭縣",
  "花蓮縣",
  "台東縣",
  "澎湖縣",
  "金門縣",
  "連江縣",
  "海外／其他",
]);

export async function readAndValidateCvFile(file: File): Promise<Uint8Array> {
  if (
    !file.name.toLowerCase().endsWith(".pdf") ||
    file.type.toLowerCase() !== "application/pdf" ||
    file.size < 5
  ) {
    throw new CvParserError("invalid_pdf");
  }
  if (file.size > MAX_CV_PDF_BYTES) {
    throw new CvParserError("file_too_large");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const signature = [0x25, 0x50, 0x44, 0x46, 0x2d];
  if (signature.some((value, index) => bytes[index] !== value)) {
    throw new CvParserError("invalid_pdf");
  }
  return bytes;
}

export function encodePdfDataUrl(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return `data:application/pdf;base64,${btoa(binary)}`;
}

export function extractResponseText(value: unknown): string {
  if (!isRecord(value)) throw new CvParserError("ai_invalid_output");
  if (typeof value.output_text === "string" && value.output_text.trim()) {
    return value.output_text;
  }
  if (!Array.isArray(value.output)) {
    throw new CvParserError("ai_invalid_output");
  }
  for (const item of value.output) {
    if (!isRecord(item) || !Array.isArray(item.content)) continue;
    for (const content of item.content) {
      if (
        isRecord(content) && content.type === "output_text" &&
        typeof content.text === "string" && content.text.trim()
      ) {
        return content.text;
      }
    }
  }
  throw new CvParserError("ai_invalid_output");
}

export function normalizeAiCvPayload(value: unknown): CvParseResult {
  if (!isRecord(value)) throw new CvParserError("ai_invalid_output");
  if (value.cv_readable !== true) throw new CvParserError("cv_unreadable");
  if (!isRecord(value.draft)) throw new CvParserError("ai_invalid_output");
  const raw = value.draft;
  const currentTitle = nullableText(raw.current_title, 100);
  const experienceRange = nullableExperienceRange(raw.experience_range);
  const currentCity = nullableCity(raw.current_city);
  const coreSkills = stringList(raw.core_skills, 20, 40);
  const targetRoles = stringList(raw.target_roles, 5, 40);
  const preferredIndustries = stringList(
    raw.preferred_industries,
    5,
    40,
  );
  const warnings = stringList(value.warnings, 8, 160);
  const draft: CvDraft = {
    current_title: currentTitle,
    experience_range: experienceRange,
    current_city: currentCity,
    core_skills: coreSkills,
    target_roles: targetRoles,
    preferred_industries: preferredIndustries,
  };
  return {
    draft,
    field_status: {
      current_title: currentTitle ? "extracted" : "missing",
      experience_range: experienceRange ? "extracted" : "missing",
      current_city: currentCity ? "extracted" : "missing",
      core_skills: coreSkills.length ? "extracted" : "missing",
      target_roles: targetRoles.length ? "suggested" : "missing",
      preferred_industries: preferredIndustries.length
        ? "suggested"
        : "missing",
    },
    warnings,
  };
}

function nullableText(value: unknown, maximumLength: number): string | null {
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new CvParserError("ai_invalid_output");
  }
  const normalized = value.trim().replace(/\s+/g, " ");
  if (!normalized || normalized.length > maximumLength) {
    throw new CvParserError("ai_invalid_output");
  }
  return normalized;
}

function nullableExperienceRange(
  value: unknown,
): CvDraft["experience_range"] {
  if (value === null) return null;
  if (typeof value !== "string" || !EXPERIENCE_RANGES.has(value)) {
    throw new CvParserError("ai_invalid_output");
  }
  return value as CvDraft["experience_range"];
}

function nullableCity(value: unknown): string | null {
  const city = nullableText(value, 60);
  if (city !== null && !TAIWAN_CITIES.has(city)) {
    throw new CvParserError("ai_invalid_output");
  }
  return city;
}

function stringList(
  value: unknown,
  maximumCount: number,
  maximumLength: number,
): string[] {
  if (!Array.isArray(value) || value.length > maximumCount) {
    throw new CvParserError("ai_invalid_output");
  }
  const result: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") {
      throw new CvParserError("ai_invalid_output");
    }
    const normalized = item.trim().replace(/\s+/g, " ");
    const key = normalized.toLocaleLowerCase("en-US");
    if (!normalized || normalized.length > maximumLength || seen.has(key)) {
      throw new CvParserError("ai_invalid_output");
    }
    seen.add(key);
    result.push(normalized);
  }
  return result;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
