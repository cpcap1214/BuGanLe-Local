import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const root = new URL('../', import.meta.url);
const source = await readFile(
  new URL('lib/career/preferences.ts', root),
  'utf8',
);
const catalog = JSON.parse(
  await readFile(new URL('lib/career/mobile-preferences.json', root), 'utf8'),
);
const compiled = ts.transpileModule(
  source.replace(
    "import catalog from './mobile-preferences.json';",
    `const catalog = ${JSON.stringify(catalog)};`,
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;
const p = await import(
  `data:text/javascript;base64,${Buffer.from(compiled).toString('base64')}`
);
const previous = {
  user_id: 'test',
  current_title: '工程師',
  experience_range: 'zero_to_two',
  current_city: '台北市',
  target_roles: ['軟體工程師'],
  preferred_cities: ['台北市'],
  core_skills: ['SQL'],
  preferred_industries: ['科技／軟體'],
  preferred_work_mode: 'hybrid',
  job_search: {
    job_types: ['full_time', 'internship'],
    highest_education: 'bachelor',
    student_status: 'studying',
    studying_degree: 'master',
    graduation_month: '2027-06',
    internship_start: 'anytime',
    internship_days: '3',
    career_change: 'yes',
    related_experience: 'none',
    entry_level: 'yes',
  },
  updated_at: '2026-01-01T00:00:00Z',
  onboarding_completed_at: '2026-01-01T00:00:00Z',
  quick_onboarding_completed_at: null,
};
const draft = p.toPreferences(previous);
const roundtrip = p.profileUpdate(previous, draft);
for (const key of [
  'current_title',
  'experience_range',
  'current_city',
  'target_roles',
  'preferred_cities',
  'core_skills',
  'preferred_industries',
  'preferred_work_mode',
  'job_search',
  'onboarding_completed_at',
])
  assert.deepEqual(roundtrip[key], previous[key]);
draft.search.job_types.push('extra');
assert.deepEqual(previous.job_search.job_types, ['full_time', 'internship']);
const clean = p.toPreferences(previous);
const sparse = p.profileUpdate(previous, {
  ...clean,
  skills: [],
  title: '',
  workMode: '',
});
assert.equal(sparse.onboarding_completed_at, null);
assert.equal(
  sparse.quick_onboarding_completed_at,
  previous.onboarding_completed_at,
);
const noInternship = p.answerSearch(clean.search, 'job_types', ['full_time']);
assert.equal(noInternship.internship_days, undefined);
assert.equal(noInternship.internship_start, undefined);
assert.equal(noInternship.highest_education, 'bachelor');
const notStudying = p.answerSearch(
  clean.search,
  'student_status',
  'not_studying',
);
assert.equal(notStudying.graduation_month, undefined);
assert.equal(notStudying.studying_degree, undefined);
const noChange = p.answerSearch(clean.search, 'career_change', 'no');
assert.equal(noChange.entry_level, undefined);
assert.equal(noChange.related_experience, undefined);
assert.deepEqual(p.toggleAnswer(['reading', 'writing'], 'none'), ['none']);
assert.deepEqual(p.toggleAnswer(['none'], 'meetings'), ['meetings']);
for (const bad of [
  { ...clean, cities: ['不限地點', '台北市'] },
  { ...clean, roles: ['SQL', 'sql'] },
  { ...clean, roles: Array.from({ length: 6 }, (_, i) => `role${i}`) },
  { ...clean, skills: ['x'.repeat(41)] },
  { ...clean, search: { job_types: [] } },
  {
    ...clean,
    search: { job_types: ['full_time'], graduation_month: 'anytime' },
  },
])
  assert.throws(() => p.profileUpdate(previous, bad));
assert(p.searchSkills('GCP').includes('Google Cloud'));
assert.equal(p.recommendedSkills(['軟體工程師', '資料分析師']).length, 12);
assert.equal(catalog.questions.length, 24);
console.log(
  'PASS: mobile profile round-trip, legacy completion, conditional cleanup, exclusive answers, limits, skill catalog and aliases.',
);
