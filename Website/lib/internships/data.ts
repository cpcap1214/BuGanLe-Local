import entries from './2027.json';
import type { Internship } from './types';
export const internships: Internship[] = entries;
export type { Internship } from './types';
export const checkedAt = '2026-10-24';
export const detailHref = (entry: Internship) => `/internships/2027/${entry.id}/`;
export const appHref = (entry: Internship) => entry.jobId ? `/app/#view=jobs&job=${encodeURIComponent(entry.jobId)}` : detailHref(entry);
export function isExpired(entry: Internship, today: string) {
  return Boolean(entry.deadline && entry.deadline < today);
}
