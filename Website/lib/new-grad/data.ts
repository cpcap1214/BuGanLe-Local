import entries from './2027.json';
import type { Opportunity } from '../opportunities/types';
export const newGrads: Opportunity[] = entries;
export const checkedAt = '2026-10-27';
export const appHref = (entry: Opportunity) =>
  entry.jobId
    ? `/app/#view=jobs&job=${encodeURIComponent(entry.jobId)}`
    : entry.officialUrl;
