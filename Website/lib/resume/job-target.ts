import type { Job } from '../career/data';
import type { ResumeJob } from './types';

export const jobSnapshotKey = (id: string) => `resume-job-snapshot:${id}`;
export const jobResumeHref = (id: string) => `/resume?job=${encodeURIComponent(id)}`;
export const toResumeJob = (job: Job): ResumeJob => ({
  id: job.id,
  title: job.title,
  company: job.companyName,
  description: [job.description, ...job.responsibilities, ...job.minimum, ...job.preferred]
    .filter(Boolean).join('\n').slice(0, 40000),
  url: job.url,
});
