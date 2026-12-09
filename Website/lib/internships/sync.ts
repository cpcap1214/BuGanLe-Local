import type { Internship, InternshipJob } from './types';

const YEAR = '2027';
const https = (value: string | undefined) => {
  try { const u = new URL(value || ''); return u.protocol === 'https:' ? u.href : ''; } catch { return ''; }
};
export async function contentHash(job: InternshipJob) {
  const bytes = new TextEncoder().encode(JSON.stringify([job.payload.title || '', job.payload.description || '']));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2,'0')).join('');
}

// Only explicit cohort/placement evidence qualifies; graduation dates and application
// deadlines are not internship years. A 2026 placement ending in 2027 is not the 2027 intake.
export function yearEvidence(job: InternshipJob): string | null {
  const title = job.payload.title || '';
  if (/\b2027\b/.test(title) && !/(?:graduat\w*|class of)\s*(?:in\s*)?2027|2027\s*(?:graduates?|畢業)/i.test(title)) return title;
  const text = [job.payload.description || '',
    ...(job.payload.qualifications?.minimum || []),
    ...(job.payload.qualifications?.preferred || []),
    ...(job.payload.responsibilities || []),
  ].join('\n').replace(/\s+/g, ' ');
  const patterns = [
    /2027\s+RDSS\s*\([^)]*\)\s*program/i,
    /實習期間\s*[：:]?\s*2027\s*(?:年|\/|\.)[\s\S]{0,65}/,
    /(?:✦\s*)2027\s*年\s*\d{1,2}\s*(?:月|[－–—-])[\s\S]{0,45}?(?:學期|暑期|全學期|全學年)實習/,
    /(?:internship (?:period|duration)|program)\s*[:(]?\s*(?:from\s+)?(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+2027\b[^.]{0,70}/i,
    /(?:internship|work full time)[^.]{0,65}\bcommencing\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+2027\b/i,
  ];
  for (const pattern of patterns) { const match = text.match(pattern); if (match) return match[0]; }
  return null;
}
export function rdssMethod(title: string, method = '一般申請') {
  return /\bRDSS\b|研發替代役/i.test(title) ? '研發替代役｜須確認役別申請資格' : method;
}
function category(job: InternshipJob) {
  if (/bank|consult|citi|goldman|hsbc|deloitte|\bey\b/i.test(job.company_name)) return '金融與顧問';
  return /engineer|software|hardware|data|科技|工程|技術|研發/i.test(job.payload.title || '') ? '科技與工程' : '商業與營運';
}
export async function mergeInternships(seeds: Internship[], jobs: InternshipJob[]): Promise<Internship[]> {
  const byId = new Map(seeds.filter(e => e.jobId).map(e => [e.jobId, e]));
  const byUrl = new Map(seeds.filter(e => !e.jobId).map(e => [https(e.officialUrl), e]));
  const matchedManual = new Set<string>();
  const result: Internship[] = [];
  for (const job of new Map(jobs.map(j => [j.id, j])).values()) {
    if (job.status !== 'active' || job.job_type !== 'internship') continue;
    const url = https(job.payload.source?.source_url);
    if (!url) continue;
    const seed = byId.get(job.id) || byUrl.get(url);
    const evidence = yearEvidence(job);
    const reviewed = seed?.reviewedHash && seed.reviewedHash === await contentHash(job);
    if (!evidence && !reviewed) continue;
    if (seed && !seed.jobId) matchedManual.add(seed.id);
    const title = job.payload.title || '';
    const unchanged = seed?.title === title;
    result.push({
      id: seed?.id || job.id.replaceAll(':','-'), jobId: job.id,
      company: seed?.company || job.company_name, companyId: job.company_id, title,
      location: job.payload.locations?.map(l => l.city || l.raw).filter(Boolean).join(' / ') || '台灣',
      category: seed?.category || category(job), officialUrl: url, programUrl: seed?.programUrl || url,
      period: seed && unchanged ? seed.period : `${YEAR}（詳細期間請見職缺）`,
      deadline: seed && unchanged ? seed.deadline : null,
      method: rdssMethod(title, seed?.method),
      note: seed?.note || '請在不幹了查看完整資格與官方申請方式。',
      checkedAt: job.last_seen_at?.slice(0,10) || seed?.checkedAt || '',
      evidence: evidence || seed?.evidence || '', reviewedHash: seed?.reviewedHash,
    });
  }
  // Official programmes not yet in the App remain curated; linked jobs must still
  // exist in the complete active internship feed, otherwise they disappear.
  result.push(...seeds.filter(e => !e.jobId && !matchedManual.has(e.id)));
  return result.sort((a,b) => a.company.localeCompare(b.company,'zh-Hant') || a.title.localeCompare(b.title,'zh-Hant'));
}
