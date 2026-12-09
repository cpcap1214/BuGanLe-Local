import type { ResumeDocument } from './types';

export type ResumeVersion = 'base' | 'tailored';

/** The visible version is also the version rendered and downloaded. */
export function exportDocument(document: ResumeDocument, version: ResumeVersion = 'tailored'): ResumeDocument {
  return { ...document, resume: version === 'base' ? document.base : document.resume };
}

export function downloadName(document: ResumeDocument, version?: ResumeVersion): string {
  const resume = exportDocument(document, version).resume;
  const safe = (value: string) => Array.from(value.trim(), (c) => c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? '-' : c).join('').slice(0, 80);
  return `${safe(resume.name) || 'Resume'}_${safe(document.job.company) || 'Resume'}${version ? `_${version}` : ''}.pdf`;
}

/** Recover legacy base-only documents without replacing an existing edited resume.
 * Keep the old base payload intact for compatibility and recovery.
 */
export function singleResumeDocument(document: ResumeDocument): ResumeDocument {
  if (document.single_content) return document;
  const r = document.resume;
  const hasContent = r.entries.length > 0 || [r.name, r.email, r.location, r.phone, r.website, r.summary, r.skills].some((value) => value.trim());
  return { ...document, single_content: true, resume: hasContent ? document.resume : structuredClone(document.base) };
}
