"""Validate restart, clean-volume installation and backup restore in an isolated project."""
from pathlib import Path
import subprocess,os,httpx,time,json,uuid
ROOT=Path(__file__).resolve().parents[1];os.chdir(ROOT)
checks=[];logs=[];backup=None
name='persistence_'+uuid.uuid4().hex[:8];password='BuganleLocal!2026'
def cmd(args,env=None,input=None):
 r=subprocess.run(args,capture_output=True,timeout=240,env=env,input=input)
 logs.append((str(args),r.stdout.decode(errors='replace'),r.stderr.decode(errors='replace')))
 if r.returncode:raise RuntimeError(r.stderr.decode(errors='replace')[-3000:])
 return r.stdout

def check(v,label):
 assert v,label
 checks.append(label);print('PASS',label,flush=True)
base=httpx.Client(base_url='http://localhost:4319/api',timeout=60)
verify=httpx.Client(base_url='http://localhost:4320/api',timeout=60)
local_env={**os.environ,'BUGANLE_PORT':'4320'}
try:
 assert base.post('/register',json={'username':name,'password':password}).status_code==200
 job=base.get('/jobs').json()['items'][0]['job_id'];base.post('/preference/'+job,json={'action':'saved'})
 cmd(['./scripts/compose.sh','restart','app'])
 for _ in range(40):
  try:
   if base.get('/health').status_code==200:break
  except httpx.HTTPError:pass
  time.sleep(.5)
 check(base.get('/me').json()['user']['username']==name,'server session persists after app restart')
 check(any(x['job_id']==job for x in base.get('/jobs',params={'view':'saved'}).json()['items']),'saved state persists after app restart')
 cmd(['./backup.sh']);backup=sorted((ROOT/'backups').iterdir())[-1]
 check((backup/'postgres.dump').stat().st_size>0 and (backup/'mongo.archive.gz').stat().st_size>0,'PostgreSQL and MongoDB backups created')
 cmd(['./scripts/compose.sh','-p','buganle-installcheck','up','--no-build','-d','--wait','--wait-timeout','180'],env=local_env)
 check(verify.get('/health').json()['jobs']==4965,'clean-volume installation imports the complete real snapshot')
 check(verify.post('/login',json={'username':'admin','password':password}).status_code==200,'fresh installation has working local demo credentials')
 metrics=verify.get('/admin/analytics').json()
 check(metrics['counts']['user_account']==3 and metrics['counts']['job_skill']==31955,'clean installation has only demo accounts and actual skill relations')
 check(metrics['mongo_events']<=1,'clean MongoDB starts without invented historical events')
 cmd(['./scripts/compose.sh','-p','buganle-installcheck','stop','app'],env=local_env)
 cmd(['./scripts/compose.sh','-p','buganle-installcheck','exec','-T','postgres','pg_restore','-U','buganle','-d','buganle','--clean','--if-exists','--no-owner'],env=local_env,input=(backup/'postgres.dump').read_bytes())
 cmd(['./scripts/compose.sh','-p','buganle-installcheck','exec','-T','mongo','mongorestore','--archive','--gzip','--drop'],env=local_env,input=(backup/'mongo.archive.gz').read_bytes())
 cmd(['./scripts/compose.sh','-p','buganle-installcheck','up','--no-build','-d','--wait','--wait-timeout','180'],env=local_env)
 check(verify.post('/login',json={'username':name,'password':password}).status_code==200,'restored PostgreSQL account can log in')
 check(any(x['job_id']==job for x in verify.get('/jobs',params={'view':'saved'}).json()['items']),'restored backup preserves saved jobs')
 verify.post('/login',json={'username':'admin','password':password})
 check(verify.get('/admin/analytics').json()['mongo_events']>0,'restored MongoDB retains action history')
 (ROOT/'artifacts/persistence-verification.json').write_text(json.dumps({'passed':len(checks),'checks':checks,'backup_tested':backup.name},ensure_ascii=False,indent=2)+'\n')
 print('ALL',len(checks),'installation and persistence checks passed',flush=True)
finally:
 try:base.delete('/account')
 except Exception:pass
 cmd(['./scripts/compose.sh','-p','buganle-installcheck','down','--volumes'],env=local_env)
 base.close();verify.close()
 (ROOT/'artifacts/installcheck.log').write_text('\n'.join('\n'.join(x) for x in logs))
