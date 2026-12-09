import {test} from 'node:test';
import assert from 'node:assert/strict';
import {creditCacheKey,readCreditCache,writeCreditCache,creditCacheVersion,batchRefunds} from '../lib/resume/credit-cache.ts';
function storage() {
 const data=new Map();
 return {getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
}
const balance={is_ultra:true,period:'2026-11',full:{free_remaining:1,monthly_remaining:29},rewrite:{free_remaining:5,monthly_remaining:98}};
const now=Date.parse('2026-11-02T00:00:00Z');
test('credits are fresh for a minute and stale for at most five minutes',()=>{
 const s=storage(),key=creditCacheKey('/api/resume','alice');
 writeCreditCache(s,key,balance,null,now);
 assert.equal(readCreditCache(s,key,now+59000).fresh,true);
 assert.equal(readCreditCache(s,key,now+60000).fresh,false);
 assert.equal(readCreditCache(s,key,now+300001),null);
 assert.equal(readCreditCache(s,creditCacheKey('/api/resume','bob'),now),null);
 assert.equal(readCreditCache(s,creditCacheKey('https://other/api/resume','alice'),now),null);
});
test('Taipei month boundary discards old quota',()=>{
 const s=storage(),key='key',saved=Date.parse('2026-11-30T15:59:50Z');
 writeCreditCache(s,key,balance,null,saved);
 assert.ok(readCreditCache(s,key,saved+9000));
 assert.equal(readCreditCache(s,key,saved+10000),null);
});
test('in-flight response cannot restore invalidated quota',()=>{
 const s=storage(),key='key',version=creditCacheVersion(s,key);
 s.setItem(key+':version','new');
 writeCreditCache(s,key,balance,version,now);
 assert.equal(readCreditCache(s,key,now),null);
});
test('corrupt and unavailable storage do not block live mode',()=>{
 const s=storage();s.setItem('key','{');
 assert.equal(readCreditCache(s,'key',now),null);
 s.setItem('key',JSON.stringify({balance:{...balance,full:{free_remaining:-1}},savedAt:now}));
 assert.equal(readCreditCache(s,'key',now),null);
 const blocked={getItem(){throw new Error()},setItem(){throw new Error()},removeItem(){throw new Error()}};
 assert.equal(readCreditCache(blocked,'key',now),null);
 assert.doesNotThrow(()=>writeCreditCache(blocked,'key',balance,null,now));
});

test('batch polling invalidates credits only when a new item fails',()=>{
 const batch=(...statuses)=>[{items:statuses.map((status,i)=>({id:'d'+i,status}))}];
 const first=batchRefunds(undefined,batch('queued','failed'));
 assert.equal(first.changed,false);
 const same=batchRefunds(first.failed,batch('running','failed'));
 assert.equal(same.changed,false);
 const done=batchRefunds(same.failed,batch('succeeded','failed'));
 assert.equal(done.changed,false);
 const refund=batchRefunds(done.failed,batch('failed','failed'));
 assert.equal(refund.changed,true);
 assert.equal(batchRefunds(refund.failed,batch('failed','failed')).changed,false);
 // A retried item leaves the failed set while running, so failing again refunds again.
 const retrying=batchRefunds(refund.failed,batch('running','failed'));
 assert.equal(retrying.changed,false);
 assert.equal(batchRefunds(retrying.failed,batch('failed','failed')).changed,true);
});
