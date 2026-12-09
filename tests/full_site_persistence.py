"""Fresh independent Docker project; restart and restore every persistent store."""
import os,subprocess,httpx,json,time,uuid,tarfile,io
from pathlib import Path
root=Path(__file__).resolve().parents[1];env={**os.environ,'BUGANLE_PORT':'4320'};project='buganle-fullcheck';checks=[]
def compose(*args,input=None):
 r=subprocess.run([str(root/'scripts/compose.sh'),'-p',project,*args],input=input,cwd=root,env=env,capture_output=True)
 if r.returncode:raise RuntimeError(r.stderr.decode()[-2000:])
 return r.stdout
def check(ok,label):
 assert ok,label
 checks.append(label);print('PASS',label,flush=True)
def login(c):
 r=c.post('/api/login',json={'username':'restoreqa','password':'BuganleLocal!2026'});assert r.status_code==200,r.text
try:
 compose('up','--no-build','-d','--wait','--wait-timeout','180')
 with httpx.Client(base_url='http://localhost:4320',timeout=30) as c:
  check(c.get('/api/health').json()['jobs']==4965,'fresh volumes initialize actual job snapshot')
  check('別再一間一間' in c.get('/').text,'fresh install serves original homepage')
  check(c.post('/api/register',json={'username':'restoreqa','password':'BuganleLocal!2026'}).status_code==200,'fresh account and session')
  job=c.get('/api/jobs').json()['items'][0];c.post('/api/preference/'+job['job_id'],json={'action':'saved'})
  d=c.post('/api/resume/documents',json={'title':'Persistence verification fixture','resume':{'name':'Persistent Local Resume'}}).json();did=d['id']
  check(c.get('/api/resume/documents/'+did).json()['document']['resume']['name']=='Persistent Local Resume','fresh resume volume writable')
  compose('restart','app');compose('up','--no-build','-d','--wait','--wait-timeout','120')
  check(c.get('/api/me').json()['user'] is not None,'server session survives restart')
  check(c.get('/api/resume/documents/'+did).status_code==200,'resume SQLite survives restart')
  time.sleep(2);compose('stop','app')
  pg=compose('exec','-T','postgres','pg_dump','-U','buganle','-d','buganle','--format=custom')
  mongo=compose('exec','-T','mongo','mongodump','--db=buganle','--archive','--gzip')
  resume=compose('run','--rm','--no-deps','-T','app','tar','-C','/app/resume-data','-czf','-','.')
  check(bool(pg) and bool(mongo) and len(resume)>100,'backup captures PostgreSQL MongoDB and resume files')
  with tarfile.open(fileobj=io.BytesIO(resume),mode='r:gz') as t:check(any(x.name.endswith('resumes.sqlite') for x in t),'resume backup includes actual SQLite database')
  # Remove only isolated test records, then restore all stores from their snapshots.
  compose('exec','-T','postgres','psql','-U','buganle','-d','buganle','-c',"DELETE FROM buganle.user_account WHERE username='restoreqa'")
  compose('exec','-T','mongo','mongosh','--quiet','--eval','db.getSiblingDB("buganle").events.deleteMany({})')
  compose('run','--rm','--no-deps','-T','app','sh','-c','find /app/resume-data -mindepth 1 -maxdepth 1 -exec rm -rf {} +')
  compose('exec','-T','postgres','pg_restore','-U','buganle','-d','buganle','--clean','--if-exists','--no-owner',input=pg)
  compose('exec','-T','mongo','mongorestore','--archive','--gzip','--drop',input=mongo)
  compose('run','--rm','--no-deps','-T','app','tar','-C','/app/resume-data','-xzf','-',input=resume)
  compose('up','--no-build','-d','--wait','--wait-timeout','120')
  login(c);check(any(x['job_id']==job['job_id'] for x in c.get('/api/jobs',params={'view':'saved'}).json()['items']),'PostgreSQL restore retains account and bookmark')
  check(c.get('/api/resume/documents/'+did).json()['document']['resume']['name']=='Persistent Local Resume','resume archive restores document and ownership')
  login_admin=c.post('/api/login',json={'username':'admin','password':'BuganleLocal!2026'});assert login_admin.status_code==200
  check(c.get('/api/admin/analytics').json()['mongo_events']>0,'MongoDB restore retains real local events')
finally:
 compose('down','--volumes','--remove-orphans')
 (root/'artifacts/full-site-persistence-verification.json').write_text(json.dumps({'passed':len(checks),'checks':checks,'isolated_project':project,'removed':True},ensure_ascii=False,indent=2))
 print('TOTAL',len(checks),flush=True)
