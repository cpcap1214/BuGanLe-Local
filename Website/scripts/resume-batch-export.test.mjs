import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prepareBatchExports } from '../lib/resume/batch-export.ts';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('prepares twenty PDFs with two in flight and counts actual completions', async () => {
  const pending = new Map();
  const progress = [];
  const started = [];
  const result = prepareBatchExports(Array.from({ length: 20 }, (_, i) => i), item => {
    started.push(item);
    assert.ok(pending.size < 2);
    const task = deferred();
    pending.set(item, task);
    return task.promise;
  }, (done, total) => progress.push([done, total]), () => true);
  assert.deepEqual(started, [0, 1]);
  // Complete the second item first, as real workers can finish out of order.
  for (let i = 0; i < 20; i++) {
    const id = [...pending.keys()].at(-1);
    const task = pending.get(id);
    pending.delete(id);
    task.resolve(`pdf-${id}`);
    await tick();
  }
  assert.equal(await result, true);
  assert.deepEqual(progress, Array.from({ length: 20 }, (_, i) => [i + 1, 20]));
  assert.equal(new Set(started).size, 20);
});

test('failure stops new exports and waits for the other worker before retry is allowed', async () => {
  const first = deferred(), second = deferred();
  const started = [];
  let settled = false;
  const failure = new Error('PDF failed');
  const result = prepareBatchExports([0, 1, 2, 3], item => {
    started.push(item);
    return item === 0 ? first.promise : second.promise;
  }, () => {}, () => true);
  const rejected = assert.rejects(result, error => error === failure).then(() => { settled = true; });
  first.reject(failure);
  await tick();
  assert.equal(settled, false);
  assert.deepEqual(started, [0, 1]);
  second.resolve('pdf-1');
  await rejected;
  assert.deepEqual(started, [0, 1]);
});

test('leaving the page stops new requests and prevents ZIP download', async () => {
  let active = true;
  const task = deferred();
  const started = [], progress = [];
  const result = prepareBatchExports([0, 1, 2], item => {
    started.push(item);
    return task.promise;
  }, done => progress.push(done), () => active);
  active = false;
  task.resolve('pdf');
  assert.equal(await result, false);
  assert.deepEqual(started, [0, 1]);
  assert.deepEqual(progress, []);
});

test('cancelled render prevents further exports and packing', async () => {
  assert.equal(await prepareBatchExports([0, 1, 2], async () => null, () => {}, () => true), false);
});

test('a batch whose PDFs the server already prepared needs no render', async () => {
  let renders = 0;
  const progress = [];
  const done = await prepareBatchExports([], async () => { renders++; return 'task'; }, (c, t) => progress.push([c, t]), () => true);
  assert.equal(done, true);
  assert.equal(renders, 0);
  assert.deepEqual(progress, []);
});
