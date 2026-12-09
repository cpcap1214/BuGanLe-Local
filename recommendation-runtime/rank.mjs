// Use the product's original scoring, eligibility, feedback and diversity functions.
import fs from 'node:fs';import zlib from 'node:zlib';
import {canonicalizeProfile,scoreCandidate,feedbackAdjustment,recommendationReasons,selectRecommendations} from './recommendation.mjs';
import {assessSearchFit} from './job_search.mjs';
import {resumeSignals,resumeMatchBoost} from './resume_recommendation.mjs';
let input='';for await(const chunk of process.stdin)input+=chunk;
const args=JSON.parse(input),taxonomy=JSON.parse(fs.readFileSync('data/taxonomy.json'));
const jobs=JSON.parse(zlib.gunzipSync(fs.readFileSync('data/jobs.json.gz')));
const features=new Map(Array.from({length:10},(_,i)=>JSON.parse(fs.readFileSync(`data/features-${i}.json`))).flat().map(f=>[f.job_id,f]));
const byId=new Map(jobs.map(j=>[j.id,j])),active=new Set(args.active),prefs=new Map(args.preferences.map(p=>[p.job_id,p]));
const mapTerms=(kind,text)=>taxonomy.filter(t=>t.kind===kind&&[t.id,t.label_zh,t.label_en,...t.aliases].some(a=>a&&text.toLowerCase().includes(a.toLowerCase()))).map(t=>t.id);
for(const job of jobs){const f=features.get(job.id);if(!f)continue;const p=job.payload;const locations=(p.locations||[]).map(l=>[l.raw,l.city,l.region].filter(Boolean).join(' ')).join(' ');f.city_ids=mapTerms('city',locations);f.industry_ids=mapTerms('industry',job.company_name+' '+String(p.industry||''));f.min_experience_years=null;f.seniority=job.experience_level||null;f.inferred_work_mode=job.work_mode||null;}
const references=state=>args.preferences.filter(p=>p.state===state&&features.has(p.job_id)&&byId.has(p.job_id)).map(p=>({feature:features.get(p.job_id),companyId:byId.get(p.job_id).company_id,reason:p.reason_code}));
const profile=canonicalizeProfile(args.profile,taxonomy),now=new Date(),resume=resumeSignals(args.resume,taxonomy),saved=references('saved'),hidden=references('hidden');
const candidates=[];
for(const job of jobs){if(!active.has(job.id)||prefs.get(job.id)?.state==='hidden')continue;if(args.recent&&Date.parse(job.first_seen_at)<now.getTime()-7*86400000)continue;const feature=features.get(job.id);if(!feature)continue;const fit=assessSearchFit(profile,feature,{...job.payload,job_type:job.job_type},now);if(!fit.eligible)continue;const r=scoreCandidate({semanticSimilarity:null,profile,feature,postedAt:job.posted_at,firstSeenAt:job.first_seen_at,now,feedbackAdjustment:feedbackAdjustment(job.company_id,feature,saved,hidden)});candidates.push({jobId:job.id,companyId:job.company_id,score:Math.max(0,r.score+fit.adjustment+resumeMatchBoost(resume,feature)),freshness:r.parts.freshness,value:{reasons:recommendationReasons(profile,feature,taxonomy,r.parts.freshness)}});}
console.log(JSON.stringify(selectRecommendations(candidates,{explorationSeed:args.user_id+':'+now.toISOString().slice(0,10)}).map((c,i)=>({id:c.jobId,score:c.score,rank:i+1,reasons:c.value.reasons}))));
