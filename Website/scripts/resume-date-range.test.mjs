import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResumeDate as parse, formatResumeDate as format } from '../lib/resume/date-range.ts';
const expected = {startMonth:'9',startYear:'2025',endMonth:'5',endYear:'2026',current:false,expected:true};
test('expected dates, parentheses and month punctuation prefill every field', () => {
  for (const value of ['Sep. 2025 – May. 2026 (Expected)', 'September 2025 — Expected May 2026', 'Sept. 2025 - May 2026（Expected）', '2025年9月 至 2026年5月（預計畢業）']) assert.deepEqual(parse(value), expected, value);
});
test('supports common English, numeric and current date ranges', () => {
  for (const value of ['2025/09-2026/05', '2025-09 - 2026-05', '09/2025 to 05/2026', 'Sep. 2025–May. 2026']) assert.deepEqual(parse(value), {...expected,expected:false}, value);
  for (const value of ['Sep. 2025 – Present', '2025年9月至今', '2025/09 至 迄今']) assert.deepEqual(parse(value), {...expected,endMonth:'',endYear:'',expected:false,current:true},value);
  assert.equal(parse('2025-09').startMonth,'9');
  assert.equal(parse('2024–2028').endYear,'2028');
  assert.equal(parse('2025/13 – 2026/01'),null);
});
test('partially selected fields and expected/current choices survive formatting', () => {
  const blank = parse('');
  for (const range of [blank, expected, {...blank,startMonth:'9'}, {...blank,startYear:'2025'}, {...blank,endYear:'2028',expected:true}, {...blank,current:true}, {...expected,current:true,expected:false,endMonth:'',endYear:''}]) assert.deepEqual(parse(format(range)),range);
});
