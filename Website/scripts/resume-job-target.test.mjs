import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toResumeJob,jobSnapshotKey,jobResumeHref} from '../lib/resume/job-target.ts';
test('job CV handoff carries complete requirements and isolates each job', () => {
 const job={id:'job/a?b',title:'Engineer',companyName:'Example',description:'Overview',responsibilities:['Build'],minimum:['Python'],preferred:['SQL'],url:'https://example.com/job'};
 assert.deepEqual(toResumeJob(job),{id:job.id,title:'Engineer',company:'Example',description:'Overview\nBuild\nPython\nSQL',url:job.url});
 assert.equal(new URL(jobResumeHref(job.id),'http://localhost').searchParams.get('job'),job.id);
 assert.notEqual(jobSnapshotKey('a'),jobSnapshotKey('b'));
 assert.equal(toResumeJob({...job,description:'x'.repeat(50000)}).description.length,40000);
});
