import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRecommendationCache } from '../lib/career/recommendation-cache.ts';
const deferred = () => { let resolve; let reject; const promise = new Promise((a,b) => {resolve=a; reject=b;}); return {promise,resolve,reject}; };
test('rapid 7d/all/7d switches share one request per range and reuse results', async () => {
  const cache = createRecommendationCache();
  const seven = deferred(), all = deferred(); let calls = 0;
  const loadSeven = () => { calls++; return seven.promise; };
  const first = cache.load('alice:v1', '7d', loadSeven);
  const other = cache.load('alice:v1', 'all', () => {calls++; return all.promise;});
  assert.equal(first, cache.load('alice:v1', '7d', loadSeven));
  all.resolve(['all']); seven.resolve(['recent']);
  await Promise.all([first,other]);
  assert.deepEqual(cache.read('alice:v1','7d'), ['recent']);
  assert.deepEqual(await cache.load('alice:v1','all',()=>{throw Error('should not fetch');}), ['all']);
  assert.equal(calls, 2);
});
test('TTL expiration reloads, including empty result sets', async () => {
  let time = 0, calls = 0; const cache = createRecommendationCache(100, () => time);
  const fetcher = async () => {calls++; return [];};
  await cache.load('alice','7d',fetcher); time = 99;
  await cache.load('alice','7d',fetcher); assert.equal(calls,1);
  time=100; assert.equal(cache.read('alice','7d'),undefined);
  await cache.load('alice','7d',fetcher); assert.equal(calls,2);
});
test('account/profile changes and explicit invalidation discard in-flight results', async () => {
  for (const mode of ['account','profile','feedback']) {
    const cache = createRecommendationCache(); const old = deferred();
    const pending = cache.load('alice:v1','all',()=>old.promise);
    const rejected = assert.rejects(pending, /context changed/);
    await Promise.resolve(); // Start the old transport before changing context.
    const scope = mode==='account' ? 'bob:v1' : mode==='profile' ? 'alice:v2' : 'alice:v1';
    if(mode==='feedback') cache.clear();
    await cache.load(scope,'all', async()=>['new']);
    old.resolve(['old']); await rejected;
    assert.deepEqual(cache.read(scope,'all'), ['new']);
  }
});
test('failed requests are shared but never cached', async () => {
  const cache=createRecommendationCache(); const bad=deferred();
  const a=cache.load('alice','7d',()=>bad.promise), b=cache.load('alice','7d',()=>bad.promise);
  assert.equal(a,b); const checked=assert.rejects(a,/offline/);bad.reject(Error('offline'));await checked;
  assert.deepEqual(await cache.load('alice','7d',async()=>['retry']), ['retry']);
});

test('logout clears both ranges even when signing back into the same account', async () => {
  const cache=createRecommendationCache();
  await cache.load('alice','7d',async()=>['old']);
  await cache.load('alice','all',async()=>['old-all']);
  cache.clear();
  assert.equal(cache.read('alice','7d'),undefined);
  assert.equal(cache.read('alice','all'),undefined);
});
test('invalidating before transport starts prevents a stale request from being sent', async () => {
  const cache=createRecommendationCache(); let calls=0;
  const pending=cache.load('alice','7d',async()=>{calls++; return [];});
  cache.clear(); await assert.rejects(pending,/context changed/); assert.equal(calls,0);
});
