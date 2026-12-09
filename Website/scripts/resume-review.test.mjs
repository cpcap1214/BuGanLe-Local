import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAllReviewChanges, reviewChanges } from '../lib/resume/review.ts';
const base = {
  name: 'Alex',
  email: '',
  phone: '',
  location: '',
  website: '',
  summary: 'Original summary',
  skills: 'React',
  entries: [
    {
      id: 'e',
      section: 'Projects',
      title: 'Project',
      organization: '',
      date: '2025',
      location: '',
      included: true,
      bullets: [
        {
          id: 'b',
          text: 'Original bullet',
          source: 'Original bullet',
          reason: '',
          requirement: '',
        },
      ],
    },
  ],
};
test('accept and keep only mutate the selected field and preserve unrelated edits', () => {
  const proposed = structuredClone(base);
  proposed.summary = 'New summary';
  proposed.entries[0].bullets[0].text = 'New bullet';
  const changes = reviewChanges(base, proposed);
  assert.equal(changes.length, 2);
  const edited = { ...structuredClone(base), name: 'User edit' };
  const accepted = changes[1].apply(edited, true);
  assert.equal(accepted.name, 'User edit');
  assert.equal(accepted.summary, 'Original summary');
  assert.equal(accepted.entries[0].bullets[0].text, 'New bullet');
  assert.equal(
    changes[1].apply(accepted, false).entries[0].bullets[0].text,
    'Original bullet',
  );
  assert.equal(base.entries[0].bullets[0].text, 'Original bullet');
});
test('entry metadata, removals and ordering remain reviewable', () => {
  const proposed = structuredClone(base);
  proposed.entries[0].date = '2026';
  proposed.entries[0].bullets = [];
  const changes = reviewChanges(base, proposed);
  assert.equal(changes.length, 2);
  const result = changes.reduce(
    (r, c) => c.apply(r, true),
    structuredClone(base),
  );
  assert.equal(result.entries[0].date, '2026');
  assert.equal(result.entries[0].bullets.length, 0);
  const restored = changes.reduce((r, c) => c.apply(r, false), result);
  assert.deepEqual(restored, base);
});

test('rejecting a removal restores original bullet and entry positions', () => {
  const original = structuredClone(base);
  original.entries[0].bullets.push({...original.entries[0].bullets[0], id:'b2',text:'Second bullet'});
  original.entries.push({...structuredClone(original.entries[0]),id:'e2',title:'Second entry',bullets:[]});
  const proposed = structuredClone(original);
  proposed.entries[0].bullets.shift();
  const change = reviewChanges(original, proposed).find(c => c.key === 'bullet:e:b');
  assert.deepEqual(change.apply(change.apply(original,true),false),original);
  proposed.entries.shift();
  const removal = reviewChanges(original,proposed).find(c => c.key === 'entry:e');
  assert.deepEqual(removal.apply(removal.apply(original,true),false),original);
});

test('legacy AI exclusion suggestions cannot change inclusion', () => {
  const proposed = structuredClone(base);
  proposed.entries[0].included = false;
  assert.deepEqual(reviewChanges(base, proposed), []);
  proposed.entries[0].date = '2026';
  const [change] = reviewChanges(base, proposed);
  assert.equal(change.after.includes('不納入履歷'), false);
  assert.equal(change.apply(structuredClone(base), true).entries[0].included, true);
});

test('apply all composes every change and keeps unrelated manual edits', () => {
  const proposed = structuredClone(base);
  proposed.summary = 'New summary';
  proposed.entries[0].bullets[0].text = 'Improved bullet';
  const current = structuredClone(base);
  current.phone = 'user-edited phone';
  const before = structuredClone(current);
  const changes = reviewChanges(base, proposed);
  const result = applyAllReviewChanges(current, changes, { summary: false });
  assert.equal(result.resume.summary, 'New summary');
  assert.equal(result.resume.entries[0].bullets[0].text, 'Improved bullet');
  assert.equal(result.resume.phone, 'user-edited phone');
  assert.ok(changes.every(change => result.review_decisions[change.key] === true));
  assert.deepEqual(current, before);
  assert.deepEqual(changes[0].apply(result.resume, false).summary, base.summary);
});
