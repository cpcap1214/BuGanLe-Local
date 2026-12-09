import type { ResumeDocument, SavedResume } from './types';

export type LibraryAction =
  | { type: 'rename'; id: string; title: string }
  | { type: 'duplicate'; id: string }
  | { type: 'delete'; id: string; revision: number };
export type LibraryResult =
  | { type: 'saved'; saved: SavedResume }
  | { type: 'deleted'; id: string };
type LibraryApi = {
  get: (id: string) => Promise<SavedResume>;
  save: (
    id: string,
    revision: number,
    document: ResumeDocument,
  ) => Promise<SavedResume>;
  create: (document: ResumeDocument) => Promise<SavedResume>;
  remove: (id: string, revision?: number) => Promise<unknown>;
};

export async function applyLibraryAction(
  api: LibraryApi,
  action: LibraryAction,
): Promise<LibraryResult> {
  if (action.type === 'delete') {
    await api.remove(action.id, action.revision);
    return { type: 'deleted', id: action.id };
  }
  const title = action.type === 'rename' ? action.title.trim() : '';
  if (action.type === 'rename' && (!title || Array.from(title).length > 300))
    throw new Error('請輸入 1 至 300 字的履歷名稱。');
  // Work from the current saved document, never the list's possibly stale body.
  const source = await api.get(action.id);
  const document = structuredClone(source.document);
  if (action.type === 'rename') {
    if (document.title === title) return { type: 'saved', saved: source };
    document.title = title;
    return {
      type: 'saved',
      saved: await api.save(source.id, source.revision, document),
    };
  }
  let prefix = '',
    remaining = 296;
  for (const { segment } of new Intl.Segmenter('zh-TW', {
    granularity: 'grapheme',
  }).segment(document.title)) {
    const length = Array.from(segment).length;
    if (length > remaining) break;
    prefix += segment;
    remaining -= length;
  }
  document.title = `${prefix}（副本）`;
  delete document.job_set_key;
  delete document.batch_id;
  delete document.batch_status;
  delete document.batch_pending;
  delete document.batch_error;
  return { type: 'saved', saved: await api.create(document) };
}
