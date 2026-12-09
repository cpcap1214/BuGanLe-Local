import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-ignore Node's built-in TypeScript runner requires the source extension.
import * as sync from '../lib/new-grad/sync.ts';
// @ts-ignore Node's built-in TypeScript runner requires the source extension.
import { loadNewGradJobs } from '../lib/new-grad/load.ts';
import type { Opportunity, OpportunityJob } from '../lib/opportunities/types';
const { mergeNewGrads, newGradContentHash, newGradEvidence } = sync;

const row = (title: string, description = ''): OpportunityJob => ({
  id: 'demo:1',
  company_id: 'demo',
  company_name: 'Demo',
  status: 'active',
  job_type: 'regular',
  payload: {
    title,
    description,
    locations: [{ city: 'Taipei', country_code: 'TW' }],
    source: { source_url: 'https://example.com/job/1' },
  },
});
const seed: Opportunity = {
  id: 'demo-1',
  jobId: 'demo:1',
  company: 'Demo',
  title: '2027 New Grad',
  location: '台北',
  category: '科技與工程',
  officialUrl: 'https://example.com/job/1',
  programUrl: 'https://example.com/job/1',
  period: '2027',
  deadline: '2026-11-27',
  method: '一般申請',
  note: '',
  checkedAt: '2026-10-27',
  evidence: '2027 New Grad',
};

test('explicit graduate intakes, campus hires and 2027 graduation requirements qualify', () => {
  for (const job of [
    row('New College Grad 2027'),
    row('2027 Campus_Digital IC Design Engineer'),
    row('2027 Full Time Analyst'),
    row('2027 Taiwan Management Associate Programme'),
    row('新鮮人預聘工程師', '2027\n年應屆畢業生'),
    row('Graduate Programme', 'Available full time commencing July 2027'),
    row('Graduate Engineer', 'Expected to graduate in June 2027'),
    row('2026 校園招募', '2026-2027 應屆畢業生'),
    row('2027 Mfg Engineer', 'A 12-month program for new college graduates.'),
  ])
    assert.ok(newGradEvidence(job), job.payload.title);
});

test('internship titles, incidental years and previous intakes do not qualify', () => {
  for (const job of [
    row('2027 Graduate Intern'),
    row('2027 Summer Analyst'),
    row('2027 Campus 實習生'),
    row('Software Engineer JR2027123'),
    row('Senior Engineer', 'Project starts in July 2027'),
    row('2027 Engineering Manager', 'Mentor new college graduates.'),
    row('Graduate Programme', 'Application deadline: July 2027'),
    row(
      'Graduate Programme',
      'Graduate programme applications close in July 2027',
    ),
    row('2026 New College Graduate', 'Must start in April 2027'),
    row('2026 New College Graduate', '2026 graduates. Start date: April 2027'),
  ])
    assert.equal(newGradEvidence(job), null, job.payload.title);
});

test('qualification-only graduation evidence is considered', () => {
  const job = row('新鮮人預聘工程師');
  job.payload.qualifications = { minimum: ['2027 年應屆畢業生'] };
  assert.ok(newGradEvidence(job));
  job.payload.qualifications = { minimum: ['2028 年應屆畢業生'] };
  assert.equal(newGradEvidence(job), null);
});

test('unknown classifications can qualify, but internships, closed jobs and overseas roles cannot', async () => {
  assert.equal(
    (
      await mergeNewGrads(
        [],
        [{ ...row('2027 Campus Hire'), job_type: 'unknown' }],
      )
    ).length,
    1,
  );
  for (const overrides of [
    { job_type: 'internship' },
    { job_type: 'other' },
    { status: 'inactive' },
    {
      payload: {
        ...row('2027 New Grad').payload,
        employment_type: 'Internship',
      },
    },
    {
      payload: {
        ...row('2027 New Grad').payload,
        locations: [{ city: 'Shanghai', country_code: 'CN' }],
      },
    },
  ])
    assert.equal(
      (await mergeNewGrads([seed], [{ ...row('2027 New Grad'), ...overrides }]))
        .length,
      0,
    );
  assert.equal((await mergeNewGrads([seed], [])).length, 0);
});

test('duplicates merge, RDSS restrictions stay visible and unsafe source URLs are rejected', async () => {
  const job = row('2027研發替代役_工程師');
  const entries = await mergeNewGrads([], [job, job]);
  assert.equal(entries.length, 1);
  assert.match(entries[0].method, /役別申請資格/);
  job.payload.source!.source_url = 'javascript:alert(1)';
  assert.equal((await mergeNewGrads([], [job])).length, 0);
});

test('reviewed deadlines expire when qualifications or description change', async () => {
  const job = row('2027 New Grad');
  const reviewed = { ...seed, reviewedHash: await newGradContentHash(job) };
  assert.equal(
    (await mergeNewGrads([reviewed], [job]))[0].deadline,
    seed.deadline,
  );
  job.payload.qualifications = { minimum: ['Updated graduation requirements'] };
  assert.equal((await mergeNewGrads([reviewed], [job]))[0].deadline, null);
  const special = row(
    '2027 Engineer',
    'Official new-hire training programme reviewed manually',
  );
  const manual = { ...seed, reviewedHash: await newGradContentHash(special) };
  assert.equal((await mergeNewGrads([manual], [special])).length, 1);
  special.payload.description = 'Now requires five years of experience';
  assert.equal((await mergeNewGrads([manual], [special])).length, 0);
});

test('candidate queries paginate, deduplicate and fail atomically', async () => {
  const requests: { p_query: string; p_offset: number }[] = [];
  const fetcher = async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(init!.body as string);
    requests.push(body);
    assert.equal(
      body.p_job_type,
      undefined,
      'unknown graduate classifications must be included',
    );
    return new Response(
      JSON.stringify(
        body.p_query === '2027' && body.p_offset === 0
          ? Array.from({ length: 500 }, (_, i) => ({
              ...row('2027 New Grad'),
              id: `demo:${i}`,
            }))
          : [row('2027 New Grad')],
      ),
    );
  };
  const config = { url: 'https://example.com', key: 'public' };
  assert.equal(
    (
      await loadNewGradJobs(
        new AbortController().signal,
        config,
        fetcher as typeof fetch,
      )
    ).length,
    500,
  );
  assert.ok(requests.some((r) => r.p_offset === 500));
  assert.ok(requests.some((r) => r.p_query === 'grad'));
  const broken = async (url: unknown, init?: RequestInit) =>
    JSON.parse(init!.body as string).p_query === '校園'
      ? new Response('unavailable', { status: 503 })
      : fetcher(url, init);
  await assert.rejects(
    loadNewGradJobs(
      new AbortController().signal,
      config,
      broken as typeof fetch,
    ),
  );
  await assert.rejects(
    loadNewGradJobs(
      new AbortController().signal,
      config,
      (async () => new Response('{"error":"invalid"}')) as typeof fetch,
    ),
  );
});

test('initial snapshot has unique App-backed jobs and official HTTPS sources', () => {
  const entries: Opportunity[] = JSON.parse(
    readFileSync(new URL('../lib/new-grad/2027.json', import.meta.url), 'utf8'),
  );
  assert.ok(entries.length > 0);
  assert.equal(new Set(entries.map((e) => e.jobId)).size, entries.length);
  for (const entry of entries) {
    assert.ok(entry.jobId);
    assert.equal(new URL(entry.officialUrl).protocol, 'https:');
    assert.match(entry.evidence, /2027/);
    assert.ok(entry.reviewedHash);
  }
});
