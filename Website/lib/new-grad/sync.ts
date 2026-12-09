import type { Opportunity, OpportunityJob } from '../opportunities/types';

const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
const graduateTitle =
  /\bgrad(?:uate)?\b|\bcampus(?=[\W_]|$)|新鮮人|應屆|校園|預聘/i;
const cohort =
  /\bnew (?:college )?grad(?:uates?)?\b|\bgraduate\b|\bcampus(?=[\W_]|$)|\bfull[ -]?time analyst\b|management associate|新鮮人|應屆|校園|預聘|研發替代役|\bRDSS\b/i;
const internshipTitle =
  /\bintern(?:ship)?\b|\b(?:summer|off.cycle) (?:analyst|associate)\b|實習|工讀/i;
const textOf = (job: OpportunityJob) =>
  normalize(
    [
      job.payload.description || '',
      ...(job.payload.qualifications?.minimum || []),
      ...(job.payload.qualifications?.preferred || []),
      ...(job.payload.responsibilities || []),
    ].join('\n'),
  );

export function newGradEvidence(job: OpportunityJob): string | null {
  const title = normalize(job.payload.title || '');
  if (internshipTitle.test(title)) return null;
  const text = textOf(job);
  // A year in a requisition ID, application deadline, or project schedule is
  // not evidence of a graduate intake.
  if (
    /(?<!\d)2027(?!\d)/.test(title) &&
    (cohort.test(title) ||
      /\bprogram(?:me)? for new college graduates?\b/i.test(text))
  )
    return title;
  if (!graduateTitle.test(title)) return null;
  const graduation = text.match(
    /2027\s*年?\s*(?:應屆)?畢業(?:生|之|的)?|(?:graduat(?:e|ing)|complet(?:e|ing|ed) (?:your |their )?(?:degree|studies))\s+(?:in|by|between)\s+[^.!?。;]{0,60}?\b2027\b/i,
  );
  if (graduation) return graduation[0];
  // A previous intake starting late must not become a new 2027 cohort.
  if (/(?<!\d)20\d{2}(?!\d)/.test(title)) return null;
  const start = text.match(
    /(?:commencing|start(?:ing)?(?: date)?\s*:?)\s+(?:(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+)?2027\b/i,
  );
  return start?.[0] || null;
}

export async function newGradContentHash(job: OpportunityJob) {
  const content = JSON.stringify([
    job.payload.title || '',
    textOf(job),
    job.payload.employment_type || '',
    job.payload.locations || [],
  ]);
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest('SHA-256', new TextEncoder().encode(content)),
    ),
    (b) => b.toString(16).padStart(2, '0'),
  ).join('');
}

function sourceUrl(job: OpportunityJob) {
  try {
    const url = new URL(job.payload.source?.source_url || '');
    return url.protocol === 'https:' ? url.href : '';
  } catch {
    return '';
  }
}
function isTaiwan(job: OpportunityJob) {
  return job.payload.locations?.some((l) =>
    l.country_code
      ? l.country_code === 'TW'
      : /\b(Taiwan|Taipei|Hsinchu|Taichung|Tainan|Kaohsiung|Taoyuan)\b|台灣|臺灣|台北|臺北|新北|新竹|台中|臺中|台南|臺南|高雄|桃園/.test(
          `${l.country || ''} ${l.raw || ''} ${l.city || ''}`,
        ),
  );
}
function category(job: OpportunityJob) {
  if (
    /bank|citi|goldman|hsbc|deloitte/i.test(job.company_name) ||
    /consultant/i.test(job.payload.title || '')
  )
    return '金融與顧問';
  return /engineer|developer|data|科技|工程|技術|研發/i.test(
    job.payload.title || '',
  )
    ? '科技與工程'
    : '商業與營運';
}
function location(job: OpportunityJob) {
  return (
    [
      ...new Set(
        job.payload.locations
          ?.map((l) =>
            l.city === 'Taiwan' && l.raw?.startsWith('Taiwan, ')
              ? l.raw.slice(8)
              : l.city || l.raw,
          )
          .filter(Boolean),
      ),
    ].join(' / ') || '台灣'
  );
}

export async function mergeNewGrads(
  seeds: Opportunity[],
  jobs: OpportunityJob[],
): Promise<Opportunity[]> {
  const byId = new Map(seeds.map((e) => [e.jobId, e]));
  const result: Opportunity[] = [];
  for (const job of new Map(jobs.map((j) => [j.id, j])).values()) {
    const title = job.payload.title || '';
    if (
      job.status !== 'active' ||
      !['regular', 'unknown'].includes(job.job_type) ||
      internshipTitle.test(title) ||
      /intern|part.time|contract/i.test(job.payload.employment_type || '') ||
      !isTaiwan(job)
    )
      continue;
    const url = sourceUrl(job);
    if (!url) continue;
    const seed = byId.get(job.id);
    const hash = seed?.reviewedHash ? await newGradContentHash(job) : '';
    const reviewed = Boolean(hash && hash === seed?.reviewedHash);
    const evidence = newGradEvidence(job);
    if (!evidence && !reviewed) continue;
    result.push({
      id: seed?.id || job.id.replaceAll(':', '-'),
      jobId: job.id,
      company: seed?.company || job.company_name,
      companyId: job.company_id,
      title,
      location: reviewed ? seed!.location : location(job),
      category: seed?.category || category(job),
      officialUrl: url,
      programUrl: url,
      period: reviewed ? seed!.period : '2027 招募（到職日請見職缺）',
      deadline: reviewed ? seed!.deadline : null,
      method: /研發替代役|\bRDSS\b/i.test(title)
        ? '研發替代役｜須確認役別申請資格'
        : '一般申請',
      note: reviewed ? seed!.note : '完整資格與到職日期請見官方職缺。',
      checkedAt: job.last_seen_at?.slice(0, 10) || seed?.checkedAt || '',
      evidence: evidence || seed!.evidence,
      reviewedHash: seed?.reviewedHash,
    });
  }
  // Every entry is backed by an App job. Closed, removed or reclassified roles
  // disappear only after the entire candidate feed has loaded successfully.
  return result.sort(
    (a, b) =>
      a.company.localeCompare(b.company, 'zh-Hant') ||
      a.title.localeCompare(b.title, 'zh-Hant'),
  );
}
