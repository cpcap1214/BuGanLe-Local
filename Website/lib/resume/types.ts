export type Bullet = {
  id: string;
  text: string;
  source: string;
  reason: string;
  requirement: string;
};
export type Entry = {
  id: string;
  section: 'Experience' | 'Projects' | 'Education';
  title: string;
  organization: string;
  date: string;
  location: string;
  included: boolean;
  bullets: Bullet[];
};
export type Resume = {
  name: string;
  email: string;
  location: string;
  phone: string;
  website: string;
  summary: string;
  skills: string;
  entries: Entry[];
};
export type ResumeJob = {
  id: string;
  title: string;
  company: string;
  description: string;
  url: string;
};
export type ResumeAssessment = {
  relevance: { score: number; reason: string };
  evidence: { score: number; reason: string };
  clarity: { score: number; reason: string };
  completeness: { score: number; reason: string };
  improvements: string[];
  generated_at: string;
  job_title: string;
  company: string;
};
export type FitReview = {
  operation_id?: string;
  score: number;
  /** Absent on reports saved before these fields existed. */
  summary?: string;
  criteria: {
    title?: string; requirement: string; importance?: 'required' | 'preferred';
    evidence: string; status: 'matched' | 'partial' | 'not_shown'; reason?: string; advice: string;
  }[];
  generated_at: string; job_title: string; company: string; source_name: string;
};
export type JobSetKey = '2027-internships' | '2027-new-grad';
export type JobSet = { key: JobSetKey; name: string; revision: number; data: { jobs: ResumeJob[]; document_id: string; uploaded: ResumeDocument | null } };
export type ResumeDocument = {
  job_set_key?: '' | JobSetKey;
  batch_pending?: boolean;
  batch_id?: string;
  batch_status?: "" | "queued" | "succeeded" | "failed";
  batch_error?: string;
  fit_review?: FitReview | null;
  review_assessment?: ResumeAssessment | null;
  section_order?: string[];
  single_content?: boolean;
  title: string;
  job: ResumeJob;
  base: Resume;
  resume: Resume;
  theme: 'engineeringresumes' | 'classic' | 'engineeringclassic' | 'moderncv' | 'sb2nov';
  layout?: { header_alignment: 'left' | 'center' | 'right'; margins: 'narrow' | 'normal' | 'wide' } | null;
  page_target: 1 | 2;
  questions: { question: string; answer: string }[];
  notes: string[];
  demo: boolean;
  review_resume?: Resume | null;
  review_original?: Resume | null;
  review_decisions?: Record<string, boolean>;
};
export type SavedResume = {
  id: string;
  revision: number;
  document: ResumeDocument;
  updated?: string;
};
export type Task = {
  id: string;
  document_id: string;
  revision: number;
  kind: 'render' | 'tailor' | 'analyze';
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  error?: string;
  result: {
    document?: ResumeDocument;
    pages?: number;
    overflow?: boolean;
  } | null;
};
export const blankResume = (): Resume => ({
  name: '',
  email: '',
  location: '',
  phone: '',
  website: '',
  summary: '',
  skills: '',
  entries: [],
});
export const blankDocument = (): ResumeDocument => ({
  title: '新的英文履歷',
  single_content: true,
  job: { id: '', title: '', company: '', description: '', url: '' },
  base: blankResume(),
  resume: blankResume(),
  theme: 'engineeringresumes',
  page_target: 1,
  questions: [],
  notes: [],
  demo: false,
});
export const newBullet = (text = ''): Bullet => ({
  id: crypto.randomUUID(),
  text,
  source: text,
  reason: '',
  requirement: '',
});
export const newEntry = (): Entry => ({
  id: crypto.randomUUID(),
  section: 'Projects',
  title: '',
  organization: '',
  date: '',
  location: '',
  included: true,
  bullets: [newBullet()],
});
