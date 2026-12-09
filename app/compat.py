from fastapi import APIRouter,Request,HTTPException
from fastapi.responses import FileResponse,JSONResponse,HTMLResponse
from pathlib import Path
from psycopg.types.json import Jsonb
from datetime import datetime,timezone
import json,gzip,uuid,re,os
from .db import ROOT,pool,emit
router=APIRouter()
with gzip.open(ROOT/'data/jobs.json.gz','rt') as f:raw_jobs={j['id']:j for j in json.load(f)}
taxonomy=json.loads((ROOT/'data/taxonomy.json').read_text())
def current(request,required=True):
 from .main import user
 return user(request,required)
def row_job(row):
 r=dict(raw_jobs.get(row['job_id'],{}));p=dict(r.get('payload',{}));p['title']=row['title'];p['description']=row.get('description',p.get('description',''));p['work_mode']=row['work_mode']
 if not p.get('locations'):p['locations']=[{'raw':x,'city':x,'country_code':'TW'} for x in row.get('locations',[])]
 if not p.get('source'):p['source']={'source_url':row.get('apply_url','')}
 r.update({'id':row['job_id'],'company_id':row['company_id'],'company_name':row['company_name'],'status':row['status'],'work_mode':row['work_mode'],'job_type':row['job_type'],'last_seen_at':str(row.get('last_seen_at',row['first_seen_at'])),'payload':p});return r
def profile(c,uid):
 r=c.execute('SELECT body FROM web_profile WHERE user_id=%s',(uid,)).fetchone()
 return r['body'] if r else None
def tier(c,uid):
 r=c.execute('SELECT tier FROM local_plan WHERE user_id=%s',(uid,)).fetchone();return r['tier'] if r else 'free'
@router.post('/api/local-supabase/rest/v1/rpc/{name}')
async def rpc(name:str,request:Request):
 args=await request.json()
 if name=='join_agent_waitlist':
  email=str(args.get('p_email','')).strip().lower()
  if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email):raise HTTPException(400,'Email 格式不正確')
  with pool.connection() as c:c.execute('INSERT INTO agent_waitlist(email) VALUES(%s) ON CONFLICT DO NOTHING',(email,));emit(c,'agent_waitlist_joined')
  return {'ok':True}
 from .main import jobs,bootstrap
 if name=='browse_companies':return [{'company_id':x['company_id'],'company_name':x['company_name'],'job_count':x['jobs']} for x in bootstrap()['companies']]
 if name!='browse_jobs':raise HTTPException(404,'Unknown RPC')
 clauses=["j.status='active'"];values=[]
 for key,col in [('p_job_id','j.job_id'),('p_company_id','j.company_id'),('p_job_type','j.job_type'),('p_work_mode','j.work_mode')]:
  if args.get(key):clauses.append(col+'=%s');values.append(args[key])
 q=args.get('p_query') or args.get('p_keyword')
 if q:clauses.append('(j.title ILIKE %s OR c.company_name ILIKE %s)');values.extend(['%'+q+'%']*2)
 limit=min(max(int(args.get('p_limit',30)),1),1000);offset=max(int(args.get('p_offset',0)),0)
 with pool.connection() as c:
  rows=c.execute('SELECT j.*,c.company_name FROM job j JOIN company c USING(company_id) WHERE '+' AND '.join(clauses)+' ORDER BY j.first_seen_at DESC,j.job_id LIMIT %s OFFSET %s',values+[limit,offset]).fetchall()
  return [row_job(x) for x in rows]
@router.post('/api/compat/table/{table}')
async def table(table:str,request:Request):
 body=await request.json();filters={x[0]:x[2] for x in body.get('filters',[])}
 with pool.connection() as c:
  if table=='jobs':
   ids=filters.get('id',[]);rows=c.execute('SELECT j.*,c.company_name FROM job j JOIN company c USING(company_id) WHERE j.job_id=ANY(%s) AND j.status=\'active\'',(ids,)).fetchall();return [row_job(x) for x in rows]
  if table!='career_profiles':raise HTTPException(404,'Unknown table')
  u=current(request);uid=u['user_id']
  if filters.get('user_id') and str(uid)!=str(filters['user_id']):raise HTTPException(403,'Owner mismatch')
  old=profile(c,uid)
  if body.get('operation')=='select':return old
  if old and filters.get('updated_at') and old['updated_at']!=filters['updated_at']:return None
  update=body.get('values') or {}
  if str(update.get('user_id',uid))!=str(uid):raise HTTPException(403,'Owner mismatch')
  default={'user_id':str(uid),'current_title':None,'experience_range':None,'current_city':None,'target_roles':[],'preferred_cities':[],'core_skills':[],'preferred_industries':[],'preferred_work_mode':None,'job_search':{},'quick_onboarding_completed_at':None,'onboarding_completed_at':None}
  new={**(old or default),**update,'user_id':str(uid),'updated_at':datetime.now(timezone.utc).isoformat()}
  # Lock the profile root before checking the editor version and replacing child sets.
  c.execute('SELECT user_id FROM career_profile WHERE user_id=%s FOR UPDATE',(uid,))
  latest=profile(c,uid)
  if old and filters.get('updated_at') and latest and latest['updated_at']!=filters['updated_at']:return None
  if old is None and latest is not None:return None
  c.execute('INSERT INTO web_profile VALUES(%s,%s) ON CONFLICT(user_id) DO UPDATE SET body=EXCLUDED.body',(uid,Jsonb(new)))
  mode={'remote_first':'remote'}.get(new.get('preferred_work_mode'),new.get('preferred_work_mode') or 'any')
  c.execute('UPDATE career_profile SET current_title=%s,preferred_work_mode=%s,revision=revision+1,updated_at=clock_timestamp() WHERE user_id=%s',(new.get('current_title') or '',mode,uid))
  for table,col,kind,items in [('user_skill','skill_id','skill',new['core_skills']),('user_target_role','occupation_id','role',new['target_roles'])]:
   ids={t['id'] for t in taxonomy if t['kind']==kind and any(str(v).casefold() in [t['id'].casefold(),t['label_zh'].casefold(),t['label_en'].casefold(),*[str(a).casefold() for a in t['aliases']]] for v in items)}
   c.execute(f'DELETE FROM {table} WHERE user_id=%s',(uid,))
   for value in ids:c.execute(f'INSERT INTO {table}(user_id,{col}) VALUES(%s,%s)',(uid,value))
  c.execute('DELETE FROM preferred_city WHERE user_id=%s',(uid,))
  for city in new['preferred_cities']:
   if city!='不限地點':
    actual={'台北市':'Taipei','新竹市':'Hsinchu','桃園市':'Taoyuan','台中市':'Taichung','台南市':'Tainan','高雄市':'Kaohsiung'}.get(city,city)
    c.execute('INSERT INTO preferred_city VALUES(%s,%s) ON CONFLICT DO NOTHING',(uid,actual))
  emit(c,'preferences_saved',uid);return new
@router.api_route('/api/compat/functions/{name}',methods=['GET','POST'])
async def functions(name:str,request:Request):
 from .main import jobs,Feedback,preference,Follow,follow
 u=current(request);uid=u['user_id'];body={}
 if request.method=='POST' and 'application/json' in request.headers.get('content-type',''):body=await request.json()
 with pool.connection() as c:plan=tier(c,uid)
 if name=='subscription-status':return {'is_pro':plan in ['pro','ultra'],'is_ultra':plan=='ultra'}
 if name=='jobs-feed' and body.get('section','recommended')=='recommended':
  import asyncio
  from store import connect
  with pool.connection() as c:
   preferences=c.execute('SELECT job_id,state,reason_code FROM job_preference WHERE user_id=%s',(uid,)).fetchall()
   active=[x['job_id'] for x in c.execute("SELECT job_id FROM job WHERE status='active'").fetchall()]
   career=profile(c,uid)
  if not career:return {'items':[],'next_cursor':None,'request_id':str(uuid.uuid4()),'algorithm_version':'original-scorer-local-v2'}
  with connect() as db:
   row=db.execute("SELECT body FROM documents WHERE owner=? ORDER BY updated DESC LIMIT 1",('user:'+str(uid),)).fetchone()
   resume=json.loads(row['body']) if row else None
  payload={'profile':career,'preferences':preferences,'active':active,'resume':resume,'recent':body.get('recommendation_window','7d')!='all','user_id':str(uid)}
  proc=await asyncio.create_subprocess_exec('node',str(ROOT/'recommendation-runtime/rank.mjs'),cwd=ROOT,stdin=asyncio.subprocess.PIPE,stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.PIPE)
  stdout,stderr=await asyncio.wait_for(proc.communicate(json.dumps(payload).encode()),timeout=30)
  if proc.returncode:raise HTTPException(503,'推薦暫時無法完成')
  selection=json.loads(stdout);ids=[x['id'] for x in selection]
  with pool.connection() as c:
   rows=c.execute('SELECT j.*,c.company_name FROM job j JOIN company c USING(company_id) WHERE j.job_id=ANY(%s)',(ids,)).fetchall()
  by_id={x['job_id']:x for x in rows}
  return {'items':[{'job':row_job(by_id[x['id']]),'rank':x['rank'],'score':x['score'],'reasons':x['reasons']} for x in selection if x['id'] in by_id],'next_cursor':None,'request_id':str(uuid.uuid4()),'algorithm_version':'original-scorer-local-v2'}
 if name=='jobs-feed':
  section=body.get('section','recommended');view={'latest':'all','recommended':'recommended','saved':'saved','hidden':'hidden'}.get(section,'all')
  result=jobs(request,view=view,page=int(body.get('cursor') or 1));request_id=str(uuid.uuid4());items=[]
  for i,x in enumerate(result['items']):
   reasons=[]
   if x['matched']:reasons.append({'message':f"符合 {x['matched']} 項技能"})
   if x['role_match']:reasons.append({'message':'符合你的理想工作方向'})
   items.append({'job':row_job(x),'reasons':reasons,'rank':i+1,'score':float(x['score'])/100})
  return {'items':items,'next_cursor':str(result['page']+1) if result['page']<result['pages'] else None,'request_id':request_id,'algorithm_version':'local-original-ui-v1'}
 if name=='job-feedback':
  action={'save':'saved','hide':'hidden','unsave':'unsaved','unhide':'unhidden'}.get(body.get('action'))
  if action:return preference(body['job_id'],Feedback(action=action,reason=body.get('hide_reason')),request)
  with pool.connection() as c:emit(c,'job_'+body.get('action','viewed'),uid,job_id=body.get('job_id'))
  return {'ok':True}
 if name=='company-follows':
  if request.method=='GET':
   with pool.connection() as c:return {'items':c.execute('SELECT company_id FROM company_follow WHERE user_id=%s',(uid,)).fetchall(),'next_cursor':None}
  return follow(body['company_id'],Follow(following=body.get('action')!='unfollow' and body.get('following',True)),request)
 if name=='career-evidence':
  with pool.connection() as c:
   c.execute('INSERT INTO web_evidence(user_id) VALUES(%s) ON CONFLICT DO NOTHING',(uid,))
   if request.method=='GET':
    r=c.execute('SELECT revision,body FROM web_evidence WHERE user_id=%s',(uid,)).fetchone();return {'revision':r['revision'],'document':r['body']}
   r=c.execute('UPDATE web_evidence SET body=%s,revision=revision+1 WHERE user_id=%s AND revision=%s RETURNING revision',(Jsonb(body['document']),uid,body['revision'])).fetchone()
   if not r:return JSONResponse({'code':'revision_conflict'},409)
   return {'revision':r['revision'],'document':body['document']}
 if name=='job-skill-match':
  with pool.connection() as c:
   rows=c.execute('SELECT s.skill_name,EXISTS(SELECT 1 FROM user_skill us WHERE us.skill_id=s.skill_id AND us.user_id=%s) AS matched FROM job_skill js JOIN skill s USING(skill_id) WHERE js.job_id=%s',(uid,request.query_params.get('job_id'))).fetchall()
  yes=[x['skill_name'] for x in rows if x['matched']];no=[x['skill_name'] for x in rows if not x['matched']]
  if plan=='free':
   if request.query_params.get('preview')!='true':return JSONResponse({'code':'pro_required'},403)
   return {'skill_preview':{'matched_skill':yes[0] if yes else None,'has_skill_data':bool(rows),'matched':len(yes),'total':len(rows)}}
  return {'skill_match':{'matched':len(yes),'total':len(rows),'score':len(yes)/len(rows) if rows else 0,'matched_skills':yes,'missing_skills':no}}
 if name=='parse-cv':
  import pymupdf,engine
  form=await request.form()
  if request.headers.get('x-ai-consent')!='2026-09-06':return JSONResponse({'code':'consent_required'},400)
  file=form.get('cv')
  if not file:return JSONResponse({'code':'invalid_pdf'},400)
  raw=await file.read()
  if not raw.startswith(b'%PDF-'):return JSONResponse({'code':'invalid_pdf'},400)
  if len(raw)>10*1024*1024:return JSONResponse({'code':'file_too_large'},400)
  try:
   with pymupdf.open(stream=raw,filetype='pdf') as pdf:text='\n'.join(p.get_text() for p in pdf)
   resume=await engine.extract(text)
  except Exception:return JSONResponse({'code':'ai_unavailable'},503)
  entries=[{'id':e.id,'kind':{'Education':'education','Projects':'project'}.get(e.section,'work'),'title':e.title or e.organization,'description':'\n'.join(b.text for b in e.bullets),'skills':[],'origin':'cv','ongoing':False,'start_month':None,'end_month':None,'degree':None,'major':None,'graduation_month':None,'student_status':None} for e in resume.entries]
  return {'request_id':str(uuid.uuid4()),'draft':{'core_skills':[s.strip() for s in resume.skills.split(',') if s.strip()] if isinstance(resume.skills,str) else []},'field_status':{},'warnings':[],'background_draft':entries,'cv_text':text}
 if name=='delete-account':
  from .main import delete_local_account
  from fastapi import Response
  response=JSONResponse({'ok':True});delete_local_account(request,response);return response
 raise HTTPException(404,'本機 API 尚未對應：'+name)
@router.post('/api/compat/events')
async def record_event(request:Request):
 body=await request.json();u=current(request,False);allowed={'job_id','company_id','source','platform','app','environment','$screen_name','provider'}
 props={k:v for k,v in body.get('properties',{}).items() if k in allowed and isinstance(v,(str,int,bool,float))}
 with pool.connection() as c:emit(c,str(body.get('event',''))[:100],u['user_id'] if u else None,**props)
 return {'ok':True}
@router.post('/api/local/plan')
async def local_plan(request:Request):
 u=current(request);body=await request.json();plan=body.get('tier')
 if plan not in ['free','pro','ultra']:raise HTTPException(400,'方案不正確')
 with pool.connection() as c:c.execute('INSERT INTO local_plan VALUES(%s,%s) ON CONFLICT(user_id) DO UPDATE SET tier=EXCLUDED.tier',(u['user_id'],plan));emit(c,'local_plan_changed',u['user_id'],tier=plan)
 return {'ok':True}
@router.get('/api/local-supabase/storage/v1/object/public/company-logos/{name}')
def logo(name:str):
 p=ROOT/'data/logos'/Path(name).name
 if not p.is_file():raise HTTPException(404)
 return FileResponse(p)
