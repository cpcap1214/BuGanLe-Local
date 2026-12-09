import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLocation, mapJob } from '../lib/career/data.ts';

test('Taiwan locations become county or city names', () => {
  assert.equal(formatLocation({ raw: 'Taipei, Taiwan' }), '台北市');
  assert.equal(formatLocation({ raw: 'New Taipei City, Taiwan' }), '新北市');
  assert.equal(formatLocation({ raw: 'Hsinchu County, Taiwan' }), '新竹縣');
  assert.equal(formatLocation({ raw: 'Neihu', country_code: 'tw' }), '台北市');
});
test('Taiwan fallbacks and locations abroad', () => {
  assert.equal(formatLocation({ raw: 'Remote, Taiwan' }), '遠端');
  assert.equal(formatLocation({ raw: 'Taiwan' }), '全台');
  assert.equal(formatLocation({ raw: 'Singapore' }), 'Singapore');
  assert.equal(formatLocation({ city: 'Tokyo' }), 'Tokyo');
});
test('mapJob removes duplicate locations', () => {
  const job = mapJob({
    id: 'j', company_id: 'c', company_name: 'C',
    payload: { locations: [{ raw: 'Taipei, Taiwan' }, { raw: 'Neihu, Taipei, Taiwan' }, { raw: 'Tokyo' }] },
  });
  assert.equal(job.location, '台北市 / Tokyo');
});
