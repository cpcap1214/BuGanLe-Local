import { batchRefunds, invalidateCreditCache } from './credit-cache';
import { client } from '../career/api';
import type { ResumeDocument, SavedResume, Task, Resume } from './types';
const apiBase = `${(process.env.NEXT_PUBLIC_RESUME_API_URL || '').replace(/\/$/, '')}/api/resume`;
import { createResumeTransport, ResumeApiError } from './transport';
export { ResumeApiError, retryableSaveError } from './transport';
const transport = createResumeTransport({
  getSession: () => client().auth.getSession(),
  refreshSession: () => client().auth.refreshSession(),
});
let creditOwner: string | null = null;
// Failed batch items already seen per account, so polling only invalidates on new refunds.
const seenRefunds = new Map<string | null, ReadonlySet<string>>();
export const bindIdentity = (owner: string | null) => { creditOwner = owner; transport.bind(owner); };
export const invalidateIdentity = () => transport.invalidate();
export async function request<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const owner = creditOwner;
  const changesCredits = init.method === 'POST' && (path === '/batches' || path.endsWith('/rewrite') || path === '/fit-check' ||
    (path.endsWith('/tasks') && typeof init.body === 'string' && JSON.parse(init.body).kind === 'tailor'));
  if (changesCredits) invalidateCreditCache(apiBase, owner);
  const r = await transport.fetch(`${apiBase}${path}`, {
    signal: AbortSignal.timeout(230_000),
    ...init,
    headers: Object.fromEntries(
      new Headers({
        ...(init.body && !(init.body instanceof FormData)
          ? { 'Content-Type': 'application/json' }
          : {}),
        ...Object.fromEntries(new Headers(init.headers)),
      }),
    ),
  });
  if (changesCredits) invalidateCreditCache(apiBase, owner);
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as { detail?: unknown };
    const labels: Record<string, string> = { title: '標題', name: '姓名', email: 'Email', phone: '電話', website: '網站連結', summary: '個人摘要', skills: '技能', description: '職缺說明', text: '成果內容', source: '原文', organization: '公司／學校', location: '地點', date: '日期', answer: '補充回答', entries: '經歷', bullets: '成果' };
    const issue = Array.isArray(body.detail) ? body.detail[0] as { loc?: string[]; type?: string; ctx?: { max_length?: number } } : null;
    const field = issue?.loc?.at(-1) ?? '';
    const validation = issue ? field === 'website'
      ? '網站連結請填寫完整的 https:// 網址，或留空。'
      : `${labels[field] || '欄位內容'}${issue.ctx?.max_length ? `超過 ${issue.ctx.max_length} 字元上限` : '格式不正確'}，請修改後儲存。` : '';
    throw new ResumeApiError(
      typeof body.detail === 'string'
        ? body.detail
        : validation ? validation
        : r.status === 409
          ? '這份履歷已在其他裝置更新，請先選擇要保留的版本。'
          : r.status === 401 ? '登入已失效，請重新登入後開啟履歷。'
          : '暫時無法完成，請檢查必填欄位與連結格式。',
      r.status,
    );
  }
  const result = await r.json();
  if (path === '/batches' && (init.method ?? 'GET') === 'GET' && Array.isArray(result)) {
    const { failed, changed } = batchRefunds(seenRefunds.get(owner), result as ResumeBatch[]);
    seenRefunds.set(owner, failed);
    if (changed) invalidateCreditCache(apiBase, owner);
  }
  if (path.startsWith('/tasks/') && result && typeof result === 'object' &&
      'kind' in result && result.kind === 'tailor' && 'status' in result && ['succeeded', 'failed'].includes(String(result.status)))
    invalidateCreditCache(apiBase, owner);
  return result as T;
}
export const health = () =>
  request<{ mode: string; ai: boolean; renderer: string }>('/health');
export const list = () => request<SavedResume[]>('/documents', { signal: AbortSignal.timeout(20_000) });
/** Source resumes only (no batch outputs), plus `include` when it is one. */
export const listSources = (include?: string) =>
  request<SavedResume[]>(`/documents?sources=1${include ? `&include=${encodeURIComponent(include)}` : ''}`, { signal: AbortSignal.timeout(20_000) });
export type ResumeIndex = { id: string; revision: number; updated: string };
export const index = () => request<ResumeIndex[]>('/documents/index', { signal: AbortSignal.timeout(15_000) });
export const get = (id: string) => request<SavedResume>(`/documents/${id}`, { signal: AbortSignal.timeout(20_000) });
export const create = (document: ResumeDocument, requestId?: string) =>
  request<SavedResume>(`/documents${requestId ? `?request_id=${encodeURIComponent(requestId)}` : ''}`, {
    method: 'POST',
    signal: AbortSignal.timeout(20_000),
    body: JSON.stringify(document),
  });
export const save = (id: string, revision: number, document: ResumeDocument) =>
  request<SavedResume>(`/documents/${id}`, {
    method: 'PUT',
    signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({ revision, document }),
  });
export const remove = (id: string, revision?: number) =>
  request(`/documents/${id}${revision === undefined ? '' : `?revision=${revision}`}`, { method: 'DELETE' });
export const start = (
  id: string,
  revision: number,
  kind: Task['kind'],
  consent: boolean,
  version: 'base' | 'tailored' = 'tailored',
) =>
  request<{ id: string }>(`/documents/${id}/tasks`, {
    method: 'POST',
    body: JSON.stringify({ revision, kind, consent, version }),
  });
export const task = (id: string) => request<Task>(`/tasks/${id}`);
export async function artifact(id: string, kind: 'pdf' | 'png') {
  const response = await transport.fetch(`${apiBase}/tasks/${id}/file/${kind}`, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error('無法取得預覽，請重新產生 PDF。');
  return URL.createObjectURL(await response.blob());
}
export async function importPdf(file: File): Promise<Resume> {
  const form = new FormData();
  form.append('file', file);
  return request('/import', {
    method: 'POST',
    body: form,
    headers: { 'x-ai-consent': 'yes' },
  });
}

export const rewriteBullet = (
  id: string,
  revision: number,
  version: 'base' | 'tailored',
  entry_id: string,
  bullet_id: string,
  style: 'concise' | 'impact' | 'job',
) =>
  request<import('./types').Bullet>(`/documents/${id}/rewrite`, {
    method: 'POST',
    body: JSON.stringify({
      revision,
      version,
      entry_id,
      bullet_id,
      style,
      consent: true,
    }),
  });

export async function readFitPdf(file: File): Promise<{ text: string }> {
  const form = new FormData();
  form.append('file', file);
  return request('/import?text_only=true', { method: 'POST', body: form, headers: { 'x-ai-consent': 'yes' } });
}

export type ResumeBatch = { id: string; set_key?: import('./types').JobSetKey | ''; items: { job_id?: string; id: string; revision: number; title: string; status: string; error?: string }[] };
export const batches = () => request<ResumeBatch[]>('/batches');
export const createBatch = (payload: { job_set_key?: import('./types').JobSetKey; request_id: string; document_id?: string; revision?: number; uploaded?: ResumeDocument; jobs: import('./types').ResumeJob[]; consent: boolean }) =>
  request<{ id: string }>('/batches', { method: 'POST', body: JSON.stringify(payload) });
export async function batchZip(id: string) {
  const response = await transport.fetch(`${apiBase}/batches/${encodeURIComponent(id)}/zip`, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error('無法下載 PDF，請重試。');
  return URL.createObjectURL(await response.blob());
}

export const jobSets = () => request<import('./types').JobSet[]>('/job-sets');
export const updateJobSet = (key: import('./types').JobSetKey, payload: {
  action: 'add' | 'remove' | 'source'; job?: import('./types').ResumeJob; job_id?: string;
  document_id?: string; uploaded?: ResumeDocument | null; revision?: number;
}) => request<import('./types').JobSet>(`/job-sets/${key}`, { method: 'PATCH', body: JSON.stringify(payload) });
