import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore Node's built-in TypeScript runner requires the source extension.
import { contentHash, mergeInternships, yearEvidence } from '../lib/internships/sync.ts';
import type { Internship, InternshipJob } from '../lib/internships/types.ts';
const row = (title: string, description = ''): InternshipJob => ({id:'demo:1',company_id:'demo',company_name:'Demo',status:'active',job_type:'internship',payload:{title,description,source:{source_url:'https://example.com/job/1'}}});
const seed: Internship = {id:'demo-1',jobId:'demo:1',company:'Demo',title:'2027 Intern',location:'台北',category:'科技與工程',officialUrl:'https://example.com/job/1',programUrl:'https://example.com/jobs',period:'2027',deadline:null,method:'一般申請',note:'',checkedAt:'2026-10-24',evidence:'2027'};

test('explicit cohorts and placement dates qualify',()=>{
 for(const j of [row('2027 Summer Intern'),row('RDSS Intern','Our 2027 RDSS (Research and Development Substitute Services) program.'),row('實習工程師','✦ 2027 年 7月- 2028 年 6月 全學期實習'),row('Tech Intern','實習期間：2027\n/2/22–2027/6/18'),row('PTA Intern','Able to commit to 8 months program (Jan 2027 until Aug 2027)')]) assert.ok(yearEvidence(j),j.payload.description);
});
test('graduation, application dates and previous-year intake do not qualify',()=>{
 for(const text of ['Class of 2027','Will graduate 2027 January onwards','Graduation conferral date between June 2027 and August 2027','Apply by January 2027','Internship duration: One year, from July 2026 to June 2027.','實習期間：2026 年 7 月至 2027 年 6 月','Mentor the 2027 internship students']) assert.equal(yearEvidence(row('Intern',text)),null,text);
});
test('linked inactive/deleted/reclassified jobs disappear; curated programmes survive',async()=>{
 const manual={...seed,id:'manual',jobId:null,officialUrl:'https://example.com/programme'};
 assert.deepEqual((await mergeInternships([seed,manual],[])).map(e=>e.id),['manual']);
 for(const j of [{...row('2027 Intern'),status:'inactive'},{...row('2027 Intern'),job_type:'regular'}]) assert.equal((await mergeInternships([seed],[j])).length,0);
});
test('new matching job joins automatically, duplicates are merged, URL matches gain App link',async()=>{
 const live=row('2027 Intern');
 const results=await mergeInternships([{...seed,jobId:null}],[live,live]);
 assert.equal(results.length,1);assert.equal(results[0].jobId,live.id);
 assert.equal((await mergeInternships([], [live])).length,1);
});
test('reviewed external evidence is invalidated when official content changes',async()=>{
 const live=row('Visiting Scientist','Masters or PhD students');
 const reviewed={...seed,title:live.payload.title!,reviewedHash:await contentHash(live)};
 assert.equal((await mergeInternships([reviewed],[live])).length,1);
 assert.equal((await mergeInternships([reviewed],[row('Visiting Scientist','New 2028 recruitment')])).length,0);
});
test('RDSS qualifications visible and unsafe official links never rendered',async()=>{
 const results=await mergeInternships([], [row('2027 RDSS Intern')]);
 assert.match(results[0].method,/役別申請資格/);
 const bad=row('2027 Intern');bad.payload.source!.source_url='javascript:alert(1)';
 assert.equal((await mergeInternships([], [bad])).length,0);
});

// @ts-ignore Node's built-in TypeScript runner requires the source extension.
import { loadInternshipJobs } from '../lib/internships/load.ts';
test('complete pagination required; a later failure cannot become an empty successful sync',async()=>{
 const calls:number[]=[];
 const mock=async (_url: unknown, init?: RequestInit) => {
   const offset=JSON.parse(init!.body as string).p_offset;calls.push(offset);
   return new Response(JSON.stringify(offset===0 ? Array.from({length:500},(_,i)=>({...row('2027 Intern'),id:`demo:${i}`})) : [row('2027 Intern')]));
 };
 assert.equal((await loadInternshipJobs(new AbortController().signal,{url:'https://example.com',key:'public'},mock as typeof fetch)).length,501);
 assert.deepEqual(calls,[0,500]);
 const broken=async (_url: unknown, init?: RequestInit) => JSON.parse(init!.body as string).p_offset===0 ? mock(_url,init) : new Response('failure',{status:503});
 await assert.rejects(loadInternshipJobs(new AbortController().signal,{url:'https://example.com',key:'public'},broken as typeof fetch));
});
test('graduation year in title is not a cohort',()=>assert.equal(yearEvidence(row('Intern - Graduating 2027')),null));

test('placement dates in official qualifications sync without turning graduation dates into cohorts', async()=>{
 const live=row('半導體設備實習生','協助機台保養與維護');
 live.payload.qualifications={minimum:['大四下學期在學學生，進行學期設備實習計畫(實習期間2027/02-2027/06)。']};
 assert.match(yearEvidence(live)!, /2027\/02/);
 assert.equal((await mergeInternships([], [live])).length,1);
 live.payload.qualifications={minimum:['Will graduate 2027 January onwards']};
 assert.equal(yearEvidence(live),null);
 live.payload.qualifications={minimum:['實習期間2026/09-2027/05']};
 assert.equal(yearEvidence(live),null);
 live.payload.qualifications={minimum:['實習期間2028/02-2028/06']};
 assert.equal((await mergeInternships([], [live])).length,0);
});
