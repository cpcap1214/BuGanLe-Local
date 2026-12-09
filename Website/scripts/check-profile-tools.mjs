process.on('uncaughtException', (e) => {
  console.error(e.message);
  process.exit(1);
});
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import ts from 'typescript';
const url = (s) =>
  'data:text/javascript;base64,' +
  Buffer.from(
    ts.transpileModule(s, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
    }).outputText,
  ).toString('base64');
const contract = url(
  await fs.readFile('../supabase/functions/_shared/match_contract.ts', 'utf8'),
);
const prefs = url(
  (await fs.readFile('lib/career/preferences.ts', 'utf8')).replace(
    "import catalog from './mobile-preferences.json';",
    'const catalog=' +
      (await fs.readFile('lib/career/mobile-preferences.json', 'utf8')) +
      ';',
  ),
);
let source = await fs.readFile('lib/career/profile-tools.ts', 'utf8');
source = source.replace(
  "import { client } from './api';",
  `const responses=[]; export const calls=[]; export const queue=(...r)=>responses.push(...r); let owner='test'; export const switchOwner=(id)=>owner=id; const client=()=>({auth:{getSession:async()=>({data:{session:{user:{id:owner}}}})},functions:{invoke:async(name,options)=>{calls.push({name,options});return responses.shift();}}});`,
);
source = source
  .replace("'./preferences'", JSON.stringify(prefs))
  .replace(
    "'../../../supabase/functions/_shared/match_contract'",
    JSON.stringify(contract),
  );
const p = await import(url(source));
const e = { ...p.emptyEntry(), title: 'Developer', skills: ['SQL'] };
const base = { revision: 3, document: { entries: [e], confirmations: [] } };
const cv = {
  request_id: 'test',
  draft: { core_skills: ['sql', 'Python'], target_roles: ['工程師'] },
  background_draft: [
    { ...e, id: 'other', title: 'developer' },
    { ...e, id: 'new', title: 'Research', kind: 'research' },
  ],
};
assert.equal(p.mergeCvEvidence(base, cv).length, 2);
assert.equal(p.mergeCvEvidence(base, cv)[0].id, e.id);
assert.equal(p.mergeCvEvidence(base, cv)[1].origin, 'cv');
const merged = p.mergeCv(
  {
    target_roles: [],
    preferred_industries: [],
    core_skills: ['SQL'],
    preferred_cities: ['台北市'],
    job_search: { job_types: ['internship'] },
  },
  cv,
);
assert.deepEqual(merged.skills, ['SQL', 'Python']);
assert.deepEqual(merged.cities, ['台北市']);
assert.deepEqual(merged.search.job_types, ['internship']);
assert.throws(() =>
  p.normalizeEvidence({
    entries: [{ ...e, start_month: '2026-12', end_month: '2025-01' }],
    confirmations: [],
  }),
);
p.queue({ data: base });
await p.saveEvidence('test', base, [e]);
assert.equal(p.calls.at(-1).options.body.revision, 3);
p.queue({
  error: { context: { json: async () => ({ code: 'revision_conflict' }) } },
});
await assert.rejects(() => p.saveEvidence('test', base, [e]), {
  code: 'revision_conflict',
});
p.queue(
  { error: { context: { json: async () => ({ code: 'pro_required' }) } } },
  { data: { skill_preview: { matched_skill: 'SQL', has_skill_data: true } } },
);
assert.equal((await p.getSkillMatch('test', 'a:b')).locked, true);
assert.match(p.calls.at(-1).name, /preview=true/);
p.queue({
  error: {
    context: { json: async () => ({ code: 'subscription_unavailable' }) },
  },
});
const before = p.calls.length;
await assert.rejects(() => p.getSkillMatch('test', 'a'), {
  code: 'subscription_unavailable',
});
assert.equal(p.calls.length, before + 1);
await assert.rejects(
  () =>
    p.parseCv(
      'test',
      new File(['bad'], 'cv.pdf'),
      new AbortController().signal,
    ),
  { code: 'invalid_pdf' },
);
p.queue({ data: cv });
await p.parseCv(
  'test',
  new File(['%PDF-test'], 'cv.pdf'),
  new AbortController().signal,
);
assert.equal(p.calls.at(-1).options.headers['x-ai-consent'], '2026-09-06');
assert.equal(p.calls.at(-1).options.body.get('schema_version'), '3');
const fullMatch={matched:1,total:2,score:0.5,matched_skills:['SQL'],missing_skills:['Python']};
p.queue({data:{skill_match:fullMatch}});assert.deepEqual(await p.getSkillMatch('test','job'),{match:fullMatch,locked:false});
const confirmation={job_id:'job',requirement_key:'a'.repeat(64),answer:'yes',note:'existing'};
p.queue({data:base});await p.saveEvidence('test',{...base,document:{...base.document,confirmations:[confirmation]}},[e]);assert.deepEqual(p.calls.at(-1).options.body.document.confirmations,[confirmation]);
p.queue({error:{context:{json:async()=>({code:'ai_unavailable',diagnostic:'openai_http_429_credit_balance_exhausted'})}}});
await assert.rejects(()=>p.careerRequest('test','parse-cv','POST'),{code:'ai_service_paused'});
p.queue({error:{context:{json:async()=>({code:'ai_unavailable',diagnostic:'openai_http_429_rate_limit_exceeded'})}}});
await assert.rejects(()=>p.careerRequest('test','parse-cv','POST'),{code:'ai_unavailable'});
p.switchOwner('another');
await assert.rejects(() => p.getEvidence('test'), { code: 'session_changed' });
console.log(
  'PASS: CV merge, evidence validation/revision conflicts, Pro gate, PDF/consent and account isolation',
);
