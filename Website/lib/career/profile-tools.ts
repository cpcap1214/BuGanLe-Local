import { client } from './api';
import { toPreferences, type Profile, type Preferences } from './preferences';
import {
  normalizeEvidence,
  type EvidenceEntry,
  type EvidenceDocument,
} from '../../../supabase/functions/_shared/match_contract';
export { normalizeEvidence };
export type { EvidenceEntry };
export type Evidence = { revision: number; document: EvidenceDocument };
export type CvDraft = {
  request_id: string;
  draft: Partial<Profile>;
  field_status: Record<string, string>;
  warnings: string[];
  background_draft: EvidenceEntry[];
  cv_text: string;
};
const errors: Record<string, string> = {
  ai_service_paused:
    '履歷解析服務暫停中，請先手動填寫求職偏好與經歷。這不是你的 PDF 問題，重新上傳暫時無法解決。',
  ai_unavailable:
    '履歷解析服務目前忙碌或暫時無法使用，請稍後重試；也可以先手動填寫。',
  ai_invalid_output: '這次未能完整辨識履歷，請重試或改用文字清晰的 PDF。',
  job_not_found: '這份職缺已無法取得，請選擇其他職缺。',
  revision_conflict: '資料已在其他裝置更新。請重新載入後再修改。',
  pro_required:
    '完整技能分析需要 Pro。請在手機 App 訂閱，再以相同帳號使用網頁。',
  subscription_unavailable: '暫時無法確認訂閱，請稍後重試。',
  profile_required: '請先完成求職偏好。',
  unauthenticated: '請重新登入。',
  unauthorized: '請重新登入。',
  invalid_pdf: '請選擇有效的 PDF 檔案。',
  file_too_large: 'PDF 不可超過 10 MB。',
  cv_unreadable: '無法辨識這份 CV，請確認 PDF 內容後重試。',
  consent_required: '請先同意使用 AI 解析履歷。',
  invalid_data: '請檢查名稱、日期及欄位長度；最多 20 筆經歷。',
  invalid_dates: '請確認年月格式與起訖順序。',
  session_changed: '帳號已變更，請重新開啟此頁。',
};
export class CareerError extends Error {
  constructor(public code: string) {
    super(errors[code] ?? '暫時無法完成，請稍後重試。');
  }
}
export async function requireOwner(owner: string) {
  const {
    data: { session },
  } = await client().auth.getSession();
  if (session?.user.id !== owner) throw new CareerError('session_changed');
}
export async function careerRequest<T>(
  owner: string,
  name: string,
  method: 'GET' | 'POST',
  body?: Record<string, unknown> | FormData,
  signal?: AbortSignal,
  headers?: Record<string, string>,
): Promise<T> {
  await requireOwner(owner);
  const response = await client().functions.invoke(name, {
    method,
    body,
    signal,
    headers,
  });
  await requireOwner(owner);
  if (response.error) {
    let code = 'unavailable';
    try {
      const failure = await response.error.context.json();
      code = failure.code ?? code;
      if (
        name === 'parse-cv' &&
        code === 'ai_unavailable' &&
        /^openai_http_429_(credit_balance_exhausted|insufficient_quota|organization_spend_limit_exceeded|project_spend_limit_exceeded|organization_usage_limit_exceeded|usage_limit_exceeded)$/.test(
          failure.diagnostic ?? '',
        )
      )
        code = 'ai_service_paused';
    } catch {
      /* Offline or cancelled */
    }
    throw new CareerError(code);
  }
  return response.data as T;
}
export const getEvidence = (owner: string) =>
  careerRequest<Evidence>(owner, 'career-evidence', 'GET');
export const saveEvidence = (
  owner: string,
  base: Evidence,
  entries: EvidenceEntry[],
) =>
  careerRequest<Evidence>(owner, 'career-evidence', 'POST', {
    revision: base.revision,
    document: normalizeEvidence({ ...base.document, entries }),
  });
export async function parseCv(owner: string, file: File, signal: AbortSignal) {
  if (file.size > 10 * 1024 * 1024) throw new CareerError('file_too_large');
  if (
    !file.name.toLowerCase().endsWith('.pdf') ||
    new TextDecoder().decode(await file.slice(0, 5).arrayBuffer()) !== '%PDF-'
  )
    throw new CareerError('invalid_pdf');
  const form = new FormData();
  form.append('schema_version', '3');
  form.append('cv', file, 'resume.pdf');
  return careerRequest<CvDraft>(owner, 'parse-cv', 'POST', form, signal, {
    'x-ai-consent': '2026-09-06',
  });
}
function mergeValues(a: string[], b: string[], limit: number) {
  const seen = new Set<string>();
  return [...a, ...b]
    .filter((v) => {
      const k = v.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, limit);
}
export function mergeCv(profile: Profile | null, cv: CvDraft): Preferences {
  const p = toPreferences(profile),
    d = cv.draft;
  p.title = d.current_title ?? p.title;
  p.experience = d.experience_range ?? p.experience;
  p.city = d.current_city ?? p.city;
  p.roles = mergeValues(p.roles, d.target_roles ?? [], 5);
  p.skills = mergeValues(p.skills, d.core_skills ?? [], 20);
  p.industries = mergeValues(p.industries, d.preferred_industries ?? [], 5);
  const edu = (cv.background_draft ?? []).filter((e) => e.kind === 'education');
  const studying = edu.find((e) => e.student_status === 'studying');
  if (studying && !p.search.student_status) {
    p.search.student_status = 'studying';
    if (studying.degree) p.search.studying_degree = studying.degree;
    if (studying.graduation_month)
      p.search.graduation_month = studying.graduation_month;
  }
  const degrees = [
    'high_school',
    'associate',
    'bachelor',
    'master',
    'doctorate',
  ];
  const completed = edu
    .filter(
      (e) =>
        e.student_status === 'not_studying' && degrees.includes(e.degree ?? ''),
    )
    .sort((a, b) => degrees.indexOf(b.degree!) - degrees.indexOf(a.degree!));
  if (!p.search.highest_education && completed[0])
    p.search.highest_education = completed[0].degree!;
  if (!p.search.education_fields)
    p.search.education_fields = [
      ...new Set(
        edu
          .map((e) => e.major)
          .filter((v): v is string => !!v && v.length <= 40),
      ),
    ].slice(0, 3);
  return p;
}
export function mergeCvEvidence(base: Evidence, cv: CvDraft) {
  const entries = [...base.document.entries];
  (cv.background_draft ?? []).forEach((e, i) => {
    if (
      !entries.some(
        (old) =>
          old.kind === e.kind &&
          old.title.toLowerCase() === e.title.toLowerCase(),
      )
    )
      entries.push({ ...e, id: `cv-${cv.request_id}-${i}`, origin: 'cv' });
  });
  return entries;
}
export const emptyEntry = (): EvidenceEntry => ({
  id: `manual-${crypto.randomUUID()}`,
  kind: 'work',
  title: '',
  description: '',
  skills: [],
  start_month: null,
  end_month: null,
  ongoing: false,
  degree: null,
  major: null,
  graduation_month: null,
  student_status: null,
  origin: 'manual',
});
export type SkillMatch = {
  matched: number;
  total: number;
  score: number;
  matched_skills: string[];
  missing_skills: string[];
};
export type SkillResult = {
  match: SkillMatch | null;
  locked: boolean;
  preview?: { matched_skill: string | null; has_skill_data: boolean; matched?: number; total?: number };
};
export async function getSkillMatch(
  owner: string,
  job: string,
  signal?: AbortSignal,
): Promise<SkillResult> {
  const name = `job-skill-match?job_id=${encodeURIComponent(job)}`;
  try {
    const r = await careerRequest<{ skill_match: SkillMatch | null }>(
      owner,
      name,
      'GET',
      undefined,
      signal,
    );
    return { match: r.skill_match, locked: false };
  } catch (e) {
    if (!(e instanceof CareerError) || e.code !== 'pro_required') throw e;
    const r = await careerRequest<{ skill_preview: SkillResult['preview'] }>(
      owner,
      `${name}&preview=true`,
      'GET',
      undefined,
      signal,
    );
    return { match: null, locked: true, preview: r.skill_preview };
  }
}
