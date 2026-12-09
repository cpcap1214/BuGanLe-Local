import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTracker, sanitizeProperties } from '../lib/analytics/core.ts';
test('OAuth credentials, private content and unexpected automatic events are removed', () => {
  assert.deepEqual(
    sanitizeProperties('job_viewed', {
      job_id: 'job-1',
      company_id: 'company-1',
      source: 'jobs',
      $current_url:
        'https://www.buganle.com/app?code=SECRET#access_token=SECRET',
      $referrer: 'https://example.com/?email=PRIVATE',
      $set: { email: 'PRIVATE' },
      $set_once: { $initial_current_url: 'SECRET' },
      email: 'PRIVATE',
      cv: 'PRIVATE CV',
      query: 'PRIVATE QUERY',
      $session_entry_url: 'SECRET',
      token: 'public-project-token',
      distinct_id: 'user-1',
      app: 'buganle_web',
    }),
    {
      job_id: 'job-1',
      company_id: 'company-1',
      source: 'jobs',
      $current_url: 'https://www.buganle.com/app',
      token: 'public-project-token',
      distinct_id: 'user-1',
      app: 'buganle_web',
    },
  );
  for (const event of ['$autocapture', '$exception', 'toString'])
    assert.equal(sanitizeProperties(event, {}), null);
});
function fake(previous) {
  const calls = [];
  const sdk = {
    get_property: () => previous,
    reset: () => {
      calls.push(['reset']);
      previous = undefined;
    },
    identify: (id) => {
      calls.push(['identify', id]);
      previous = id;
    },
    capture: (event, properties) => calls.push([event, properties]),
  };
  return { sdk, calls };
}
test('anonymous browsing links to login; account switch and logout reset first', () => {
  const { sdk, calls } = fake();
  const tracker = createTracker(sdk);
  tracker.capture('job_saved', { job_id: 'too-early' });
  tracker.identify(null);
  tracker.capture('job_viewed', { job_id: 'one', email: 'secret' });
  tracker.identify('A');
  tracker.identify('B');
  tracker.identify(null);
  assert.deepEqual(calls, [
    ['job_viewed', { job_id: 'one' }],
    ['identify', 'A'],
    ['reset'],
    ['identify', 'B'],
    ['reset'],
  ]);
});
test('persisted identity resets before guest events', () => {
  const { sdk, calls } = fake('old-user');
  const tracker = createTracker(sdk);
  tracker.identify(null);
  tracker.capture('app_opened', { launch_type: 'cold' });
  assert.deepEqual(calls, [['reset'], ['app_opened', { launch_type: 'cold' }]]);
});
test('SDK failures do not throw or attribute events to uncertain identities', () => {
  const { sdk, calls } = fake('old-user');
  sdk.reset = () => {
    throw new Error('storage denied');
  };
  const tracker = createTracker(sdk);
  assert.doesNotThrow(() => tracker.identify('new-user'));
  tracker.capture('job_saved', { job_id: 'one' });
  assert.deepEqual(calls, []);
});
