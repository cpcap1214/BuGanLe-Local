"""Real HTTP integration checks against the running LOCAL system; cleans owned fixtures."""
import httpx,uuid,time,json,concurrent.futures,os
from pathlib import Path
BASE=os.getenv('BUGANLE_TEST_URL','http://localhost:4319')+'/api'
PASSWORD='BuganleLocal!2026'
results=[]
def check(condition,label):
 assert condition,label
 results.append(label);print('PASS',label,flush=True)
def client():return httpx.Client(base_url=BASE,timeout=45)
def profile_body(p):return {k:p[k] for k in ['revision','current_title','experience_range','preferred_work_mode','skills','roles','cities']}
a=client();b=client();other=client();admin=client();guest=client();job=None
try:
 check(guest.get('/health').json()['ok'],'PostgreSQL and MongoDB healthy')
 data=guest.get('/bootstrap').json();check(data['counts']['jobs']>=4000,'real job snapshot loaded')
 check(data['manifest']['job_skill_rows']>10000,'real skill relation exceeds ten thousand rows')
 listing=guest.get('/jobs').json();first=listing['items'][0]
 check(listing['total']>4000 and len(listing['items'])==24,'server pagination and actual job list')
 check(guest.get('/jobs',params={'q':"' OR 1=1; --"}).status_code==200,'search values stay SQL parameters')
 check(guest.get('/admin/analytics').status_code==401,'anonymous cannot read admin analytics')
 name='qa_'+uuid.uuid4().hex[:10]
 for c,n in [(a,name),(other,name+'_other')]:check(c.post('/register',json={'username':n,'password':PASSWORD,'display_name':'整合驗證帳號'}).status_code==200,'create independent local account')
 check(b.post('/login',json={'username':name,'password':PASSWORD}).status_code==200,'second client logs into the same account')
 check(a.get('/admin/analytics').status_code==403,'normal user cannot read admin analytics')
 check(admin.post('/login',json={'username':'admin','password':PASSWORD}).status_code==200,'admin login')
 check(admin.post('/admin/jobs',json={'company_id':first['company_id'],'title':'整合測試專用職缺','description':'此筆僅由自動化測試建立，結束後刪除。','apply_url':'https://example.com/local-qa'}).status_code==200,'admin can create a manual job')
 # Use the exact owned fixture ID, never a public snapshot job for mutations.
 job=admin.get('/jobs',params={'q':'整合測試專用職缺','view':'admin'}).json()['items'][0]['job_id']
 check(a.post('/preference/'+job,json={'action':'hidden'}).status_code==400,'hide requires a valid reason')
 check(a.post('/preference/'+job,json={'action':'saved'}).status_code==200,'save job')
 check(any(x['job_id']==job for x in b.get('/jobs',params={'view':'saved'}).json()['items']),'saved state syncs across independent clients')
 check(not other.get('/jobs',params={'view':'saved'}).json()['items'],'another user cannot see private saved jobs')
 check(a.post('/preference/'+job,json={'action':'hidden','reason':'wrong_role'}).status_code==200,'save changes to hide with one state')
 check(a.post('/preference/'+job,json={'action':'unsaved'}).json()['changed'] is False,'stale unsave cannot delete a newer hidden state')
 check(any(x['job_id']==job for x in b.get('/jobs',params={'view':'hidden'}).json()['items']),'hidden state remains')
 a.post('/preference/'+job,json={'action':'saved'})
 j=admin.get('/job/'+job).json()
 update={'revision':j['revision'],'title':j['title'],'status':'inactive','job_type':j['job_type'],'work_mode':j['work_mode']}
 check(admin.put('/admin/job/'+job,json=update).status_code==200,'admin soft deactivates a job')
 saved=a.get('/jobs',params={'view':'saved'}).json()['items']
 check(any(x['job_id']==job and x['status']=='inactive' for x in saved),'deactivation preserves saved history')
 p=profile_body(a.get('/profile').json());p['current_title']='A 的最新資料';p['skills']=[data['skills'][0]['skill_id']];p['roles']=[data['roles'][0]['occupation_id']]
 p2={**p,'current_title':'B 的同版修改'}
 with concurrent.futures.ThreadPoolExecutor() as executor:
  replies=list(executor.map(lambda pair:pair[0].put('/profile',json=pair[1]),[(a,p),(b,p2)]))
 check(sorted(r.status_code for r in replies)==[200,409],'two simultaneous same-revision writes produce one success and one conflict')
 current=a.get('/profile').json();invalid=profile_body(current);invalid['skills']=['missing-skill']
 check(a.put('/profile',json=invalid).status_code==400,'unknown skill is rejected by foreign key')
 check(a.get('/profile').json()['revision']==current['revision'],'failed child-table update rolls back profile revision')
 check(a.get('/jobs',params={'view':'recommended'}).status_code==200,'local recommendation needs no AI key')
 check(a.post('/follow/'+first['company_id'],json={'following':True}).status_code==200,'follow company')
 check(first['company_id'] in b.get('/follows').json(),'follow state syncs to second client')
 check(a.post('/logout',headers={'Origin':'https://foreign.invalid'},json={}).status_code==403,'cross-origin writes are rejected')
 detail=a.get('/job/'+first['job_id']);check(detail.status_code==200 and detail.json()['description'],'real description and skills are available')
 benchmark=admin.post('/admin/benchmark',json={}).json();check(benchmark['same_results'] and benchmark['rows']>=4000,'index experiment preserves actual query results')
 for _ in range(15):
  analytics=admin.get('/admin/analytics').json()
  if analytics['pending_events']==0 and analytics['mongo_events']>0:break
  time.sleep(1)
 check(analytics['pending_events']==0 and any(x['_id']=='job_viewed' for x in analytics['behavior']),'transaction outbox delivers real actions to MongoDB')
 before=a.get('/me').json()['user'];a.post('/logout',json={});check(a.get('/me').json()['user'] is None,'logout revokes server session')
 a.post('/login',json={'username':name,'password':PASSWORD})
 out=Path(__file__).resolve().parents[1]/'artifacts';out.mkdir(exist_ok=True)
 (out/'api-verification.json').write_text(json.dumps({'passed':len(results),'checks':results,'snapshot':data['manifest'],'benchmark':benchmark},ensure_ascii=False,indent=2,default=str))
 print('ALL',len(results),'API checks passed',flush=True)
finally:
 if job:assert admin.delete('/admin/job/'+job).status_code==200
 for c in [a,other]:
  try:assert c.delete('/account').status_code==200
  except Exception:pass
 for c in [a,b,other,admin,guest]:c.close()
