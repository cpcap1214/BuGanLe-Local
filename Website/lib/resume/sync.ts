import type { ResumeDocument, SavedResume } from './types';

function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b))
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length &&
      a.every((value, index) => sameValue(value, b[index]));
  const left = a as Record<string, unknown>, right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length &&
    keys.every(key => Object.hasOwn(right, key) && sameValue(left[key], right[key]));
}

// API validation supplies these defaults and can reorder object keys. Neither
// changes the user's content; array order and whitespace still matter.
const comparable = (document: ResumeDocument) => ({
  ...document,
  job_set_key: document.job_set_key ?? '',
  batch_id: document.batch_id ?? '',
  batch_status: document.batch_status ?? '',
  batch_error: document.batch_error ?? '',
  batch_pending: document.batch_pending ?? false,
  layout: document.layout ?? null,
  fit_review: document.fit_review ?? null,
  review_assessment: document.review_assessment ?? null,
  section_order: document.section_order ?? [],
  review_resume: document.review_resume ?? null,
  review_original: document.review_original ?? null,
  review_decisions: document.review_decisions ?? {},
});
export const sameDocument = (a: ResumeDocument, b: ResumeDocument) =>
  sameValue(comparable(a), comparable(b));

export type SyncDecision = 'unchanged' | 'acknowledge' | 'replace' | 'conflict' | 'deleted';

// Called again after a network response, using the current draft, not the draft
// captured when the request started. A newer edit must never be overwritten.
export function reconcileResume(
  saved: SavedResume,
  draft: ResumeDocument,
  remote: SavedResume | null,
): SyncDecision {
  if (!remote) return 'deleted';
  if (remote.id !== saved.id || remote.revision < saved.revision) return 'unchanged';
  if (sameDocument(draft, remote.document)) return 'acknowledge';
  if (remote.revision === saved.revision) return 'unchanged';
  return sameDocument(draft, saved.document) ? 'replace' : 'conflict';
}

type DraftStorage = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;
export type RecoveryDraft = {
  id: string;
  revision: number;
  document: ResumeDocument;
  at: number;
  key: string;
};
const prefix = (owner: string) => `resume-draft:v1:${encodeURIComponent(owner)}:`;
const keyFor = (owner: string, id: string, editor: string) =>
  `${prefix(owner)}${encodeURIComponent(id)}:${editor}`;

function readDrafts(storage: DraftStorage, owner: string, id?: string): RecoveryDraft[] {
  const drafts: RecoveryDraft[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (!key?.startsWith(id === undefined ? prefix(owner) : `${prefix(owner)}${encodeURIComponent(id)}:`)) continue;
    try {
      const value = JSON.parse(storage.getItem(key) || 'null');
      if (typeof value?.id !== 'string' || (id !== undefined && value.id !== id) || !Number.isInteger(value.revision) || value.revision < 1 ||
          !Number.isFinite(value.at) || typeof value.document?.title !== 'string' ||
          !Array.isArray(value.document?.resume?.entries) ||
          !Array.isArray(value.document?.base?.entries) ||
          !value.document?.job || !Array.isArray(value.document?.questions)) continue;
      drafts.push({ ...value, key });
    } catch { /* A damaged local backup does not block loading the server copy. */ }
  }
  return drafts.sort((a, b) => b.at - a.at);
}

export function recoverDraft(storage: DraftStorage, owner: string, saved: SavedResume, editor: string) {
  const drafts = readDrafts(storage, owner, saved.id)
    .filter(d => !sameDocument(d.document, saved.document));
  return drafts.find(d => d.key === keyFor(owner, saved.id, editor)) ?? drafts[0] ?? null;
}

export function recoverMissingDraft(storage: DraftStorage, owner: string, savedIds: string[], requestedId?: string | null) {
  const existing = new Set(savedIds);
  return readDrafts(storage, owner, requestedId ?? undefined).find(draft => !existing.has(draft.id)) ?? null;
}

export function retainDraft(storage: DraftStorage, owner: string, editor: string, saved: SavedResume, document: ResumeDocument) {
  const key = keyFor(owner, saved.id, editor);
  if (sameDocument(document, saved.document)) storage.removeItem(key);
  else storage.setItem(key, JSON.stringify({ id: saved.id, revision: saved.revision, document, at: Date.now() }));
}

// Remove only the exact backup that was acknowledged or explicitly resolved.
// A different tab may have written a new draft while a request was in flight.
export function clearRecovery(storage: DraftStorage, draft: RecoveryDraft) {
  try {
    const current = JSON.parse(storage.getItem(draft.key) || 'null');
    if (current?.at === draft.at && sameDocument(current.document, draft.document))
      storage.removeItem(draft.key);
  } catch { /* Keep other drafts untouched. */ }
}

export function clearSavedDrafts(storage: DraftStorage, owner: string, saved: SavedResume) {
  for (const draft of readDrafts(storage, owner, saved.id)) {
    if (sameDocument(draft.document, saved.document)) clearRecovery(storage, draft);
  }
}

export function discardDraft(storage: DraftStorage, owner: string, id: string, editor: string) {
  storage.removeItem(keyFor(owner, id, editor));
}
