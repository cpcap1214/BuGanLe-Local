"""Integration checks use real local HTTP services and actual configured AI; no mocks."""
import httpx,uuid,time,json,copy,concurrent.futures
from pathlib import Path
BASE='http://localhost:4319';root=Path(__file__).resolve().parents[1];checks=[]
a=httpx.Client(base_url=BASE,timeout=180);b=httpx.Client(base_url=BASE,timeout=30);guest=httpx.Client(base_url=BASE,timeout=30)
name='fullqa_'+uuid.uuid4().hex[:10];password='BuganleLocal!2026'
def check(ok,label):
 assert ok,label
 checks.append(label);print('PASS',label,flush=True)
def post(c,path,body,code=200):
 r=c.post(path,json=body);assert r.status_code==code,(path,r.status_code,r.text[:600]);return r.json()
def get(c,path,code=200):
 r=c.get(path);assert r.status_code==code,(path,r.status_code,r.text[:600]);return r.json()
def poll(tid):
 deadline=time.monotonic()+300
 while time.monotonic()<deadline:
  t=get(a,'/api/resume/tasks/'+tid)
  if t['status'] in ['succeeded','failed']:
   assert t['status']=='succeeded',t
   return t
  time.sleep(1)
 raise AssertionError('task deadline '+tid)
try:
 check(get(guest,'/api/health')['jobs']==4965,'original site uses actual 4965-row PostgreSQL snapshot')
 check(get(guest,'/api/resume/health')['ai'],'AI key configured server-side')
 check(guest.get('/api/resume/documents').status_code==401,'resume APIs require local account')
 for path in ['/','/app/','/login/','/resume/','/ai-resume/','/agent/','/internships/2027/','/new-grad/2027/','/android-testing/','/docs/','/privacy/','/terms/','/local-login','/local-settings','/course-admin']:
  r=guest.get(path);check(r.status_code==200 and '<' in r.text,'original or course route: '+path)
 post(a,'/api/register',{'username':name,'password':password});post(b,'/api/register',{'username':name+'_other','password':password})
 uid=get(a,'/api/me')['user']['user_id'];check(bool(uid),'local registration creates authenticated session')
 companies=post(guest,'/api/local-supabase/rest/v1/rpc/browse_companies',{});check(len(companies)==99 and sum(x['job_count'] for x in companies)==4965,'original company directory contract and counts')
 rows=post(guest,'/api/local-supabase/rest/v1/rpc/browse_jobs',{'p_query':'Micron','p_limit':31});job=rows[0];jid=job['id'];check(len(rows)==31 and all('Micron' in x['company_name'] for x in rows),'original search and pagination contract')
 check(post(guest,'/api/local-supabase/rest/v1/rpc/browse_jobs',{'p_job_id':jid})[0]['id']==jid,'deep link resolves exact actual job')
 p={'user_id':uid,'target_roles':['軟體工程師'],'preferred_cities':['不限地點'],'core_skills':['Python','SQL'],'preferred_industries':[],'job_search':{'job_types':['full_time','internship']},'quick_onboarding_completed_at':time.strftime('%Y-%m-%dT%H:%M:%SZ')}
 saved=post(a,'/api/compat/table/career_profiles',{'operation':'insert','values':p,'filters':[]});check(saved['core_skills']==p['core_skills'],'original onboarding profile persists')
 changed=post(a,'/api/compat/table/career_profiles',{'operation':'update','values':{'current_title':'Backend Engineer'},'filters':[['user_id','eq',uid],['updated_at','eq',saved['updated_at']]]});stale=post(a,'/api/compat/table/career_profiles',{'operation':'update','values':{'current_title':'stale'},'filters':[['updated_at','eq',saved['updated_at']]]});check(changed['current_title']=='Backend Engineer' and stale is None,'original profile optimistic concurrency')
 denied=b.post('/api/compat/table/career_profiles',json={'operation':'select','filters':[['user_id','eq',uid]]});check(denied.status_code==403,'profile owner isolation')
 feed=post(a,'/api/compat/functions/jobs-feed',{'section':'recommended','recommendation_window':'all'});check(0<len(feed['items'])<=10 and feed['algorithm_version']=='original-scorer-local-v2','original recommendation functions execute locally')
 post(a,'/api/compat/functions/job-feedback',{'job_id':jid,'action':'save'});savedfeed=post(a,'/api/compat/functions/jobs-feed',{'section':'saved'});check(any(x['job']['id']==jid for x in savedfeed['items']),'original bookmark feed')
 post(a,'/api/compat/functions/job-feedback',{'job_id':jid,'action':'hide','hide_reason':'wrong_role'});check(any(x['job']['id']==jid for x in post(a,'/api/compat/functions/jobs-feed',{'section':'hidden'})['items']),'original hidden feed and reason')
 post(a,'/api/compat/functions/job-feedback',{'job_id':jid,'action':'unhide'})
 check(a.get('/api/compat/functions/job-skill-match',params={'job_id':jid}).status_code==403,'free skill analysis retains Pro gate')
 post(a,'/api/local/plan',{'tier':'ultra'});check(get(a,'/api/compat/functions/subscription-status')['is_ultra'],'local plan persists and enables original features')
 match=get(a,'/api/compat/functions/job-skill-match?job_id='+jid);check(match['skill_match']['total']>0,'actual job skill analysis')
 post(a,'/api/compat/functions/company-follows',{'company_id':job['company_id'],'action':'follow'});check(any(x['company_id']==job['company_id'] for x in get(a,'/api/compat/functions/company-follows')['items']),'original follow-company contract')
 evidence=get(a,'/api/compat/functions/career-evidence');check(evidence['document']=={'entries':[],'confirmations':[]},'career evidence starts with valid original schema')
 ev=post(a,'/api/compat/functions/career-evidence',{'revision':evidence['revision'],'document':evidence['document']});check(ev['revision']==1,'career evidence persists with revision')
 check(a.post('/api/compat/functions/career-evidence',json={'revision':0,'document':evidence['document']}).status_code==409,'career evidence stale revision rejected')
 resume={'name':'Local Integration Verification','email':'local-verification@example.com','location':'Taipei, Taiwan','skills':'Python, SQL, PostgreSQL, React','entries':[{'id':'project','section':'Projects','title':'BuGanLe Local Deployment','organization':'Course project','date':'2026','bullets':[{'id':'bullet','text':'Built a Python job search API backed by PostgreSQL with search and saved jobs.','source':'Built a Python job search API backed by PostgreSQL with search and saved jobs.'}]}]}
 doc={'title':'Integration verification fixture','base':resume,'resume':resume,'job':{'id':jid,'title':job['payload']['title'],'company':job['company_name'],'description':str(job['payload'].get('description',''))[:12000] or 'Build Python and SQL backend services. Maintain PostgreSQL databases and API tests.'}}
 created=post(a,'/api/resume/documents',doc);did=created['id'];revision=created['revision'];check(bool(did),'original resume document create')
 check(b.get('/api/resume/documents/'+did).status_code==404,'resume ownership isolation')
 edited=copy.deepcopy(created['document']);edited['title']='Updated integration fixture';r=a.put('/api/resume/documents/'+did,json={'revision':revision,'document':edited});assert r.status_code==200,r.text;revision=r.json()['revision'];check(revision==2,'original resume editing with revision')
 check(a.put('/api/resume/documents/'+did,json={'revision':1,'document':doc}).status_code==409,'original resume conflict protection')
 t=post(a,f'/api/resume/documents/{did}/tasks',{'revision':revision,'kind':'render','version':'base'});result=poll(t['id']);pdf=a.get('/api/resume/tasks/'+t['id']+'/file/pdf');check(pdf.status_code==200 and pdf.content.startswith(b'%PDF-'),'original Chromium PDF renderer and download')
 (root/'artifacts/full-site-resume.pdf').write_bytes(pdf.content)
 import pymupdf
 with pymupdf.open(stream=pdf.content,filetype='pdf') as document:text='\n'.join(p.get_text() for p in document)
 check(resume['name'] in text and 'PostgreSQL' in text,'exported PDF contains actual edited text')
 sets=get(a,'/api/resume/job-sets');check(len(sets)==2,'original internship and new-grad job sets')
 r=a.patch('/api/resume/job-sets/2027-internships',json={'action':'add','job':doc['job']});check(r.status_code==200,'original job-set persistence')
 # Real AI requests. The resume is an explicitly identified test fixture, never production data.
 rewrite=post(a,f'/api/resume/documents/{did}/rewrite',{'revision':revision,'version':'base','entry_id':'project','bullet_id':'bullet','style':'concise','consent':True});check(bool(rewrite['text']),'real AI single-bullet rewrite via .env')
 fit=post(a,'/api/resume/fit-check',{'resume':resume,'job':doc['job'],'consent':True});check(isinstance(fit.get('score'),int) or isinstance(fit.get('review',{}).get('score'),int),'real AI job-fit review via .env')
 imported=a.post('/api/resume/import',files={'file':('verification.pdf',pdf.content,'application/pdf')},headers={'x-ai-consent':'yes'});check(imported.status_code==200,'original real AI PDF import')
 parsed=a.post('/api/compat/functions/parse-cv',files={'cv':('verification.pdf',pdf.content,'application/pdf')},headers={'x-ai-consent':'2026-09-06'});check(parsed.status_code==200 and parsed.json()['background_draft'],'original preference CV import with real AI')
 batch=post(a,'/api/resume/batches',{'request_id':str(uuid.uuid4()),'document_id':did,'revision':revision,'jobs':[doc['job']],'consent':True});bid=batch['id'];deadline=time.monotonic()+300
 while time.monotonic()<deadline:
  batchrow=next(x for x in get(a,'/api/resume/batches') if x['id']==bid)
  if all(x['status'] not in ['queued','running'] for x in batchrow['items']):break
  time.sleep(2)
 check(all(x['status']=='succeeded' for x in batchrow['items']),'original real AI batch tailoring')
 archive=a.get('/api/resume/batches/'+bid+'/zip');check(archive.status_code==200 and archive.content.startswith(b'PK'),'original batch ZIP export')
 check(a.post('/api/logout',headers={'Origin':'https://foreign.invalid'}).status_code==403,'same-origin write protection')
finally:
 for c in [a,b]:
  try:c.delete('/api/account')
  except Exception:pass
 (root/'artifacts/full-site-api-verification.json').write_text(json.dumps({'passed':len(checks),'checks':checks},ensure_ascii=False,indent=2))
 print('TOTAL',len(checks),flush=True)
