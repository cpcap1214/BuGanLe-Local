from contextlib import asynccontextmanager
from pathlib import Path
from datetime import datetime,timezone
from urllib.parse import urlparse
import os,json,hashlib,secrets,threading,time,statistics,uuid
from fastapi import FastAPI,Request,HTTPException,Response
from fastapi.responses import FileResponse,JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel,Field
from pymongo import MongoClient,ASCENDING
from psycopg.types.json import Jsonb
from psycopg import errors
from .db import ROOT,pool,initialize,emit,password_hash,password_ok
mongo=MongoClient(os.getenv('MONGO_URL','mongodb://localhost:27119'),serverSelectionTimeoutMS=2500)
events=mongo.buganle.events
stop_worker=threading.Event()
def flush_events():
 with pool.connection() as c:
  rows=c.execute('SELECT * FROM event_outbox WHERE delivered_at IS NULL ORDER BY created_at LIMIT 50 FOR UPDATE SKIP LOCKED').fetchall()
  for row in rows:
   events.update_one({'event_id':str(row['event_id'])},{'$setOnInsert':{'event_id':str(row['event_id']),'event':row['event'],'timestamp':row['created_at'],'person_id':str(row['actor_id']) if row['actor_id'] else None,'properties':row['properties']}},upsert=True)
   c.execute('UPDATE event_outbox SET delivered_at=now() WHERE event_id=%s',(row['event_id'],))
 return len(rows)
def deliver_loop():
 while not stop_worker.is_set():
  try:flush_events()
  except Exception as ex:print('Event delivery will retry:',type(ex).__name__,flush=True)
  stop_worker.wait(1)
@asynccontextmanager
async def lifespan(app):
 initialize();pool.open();pool.wait(timeout=30)
 mongo.admin.command('ping')
 events.create_index('event_id',unique=True)
 events.create_index([('event',ASCENDING),('timestamp',ASCENDING)])
 events.create_index([('person_id',ASCENDING),('timestamp',ASCENDING)])
 worker=threading.Thread(target=deliver_loop,daemon=True);worker.start()
 from .resume_bridge import service as resume_service
 async with resume_service.router.lifespan_context(resume_service):
  yield
 stop_worker.set();worker.join(timeout=5);pool.close();mongo.close()
app=FastAPI(title='不幹了 BuGanLe 本機課程版',version='2.0.0',docs_url='/api/docs',lifespan=lifespan)
class OriginCheck:
 def __init__(self,app):self.app=app
 async def __call__(self,scope,receive,send):
  if scope['type']=='http' and scope['method'] not in ['GET','HEAD','OPTIONS']:
   headers=dict(scope['headers']);origin=headers.get(b'origin',b'').decode()
   if origin and urlparse(origin).netloc!=headers.get(b'host',b'').decode():
    await JSONResponse({'detail':'來源不符'},status_code=403)(scope,receive,send);return
  await self.app(scope,receive,send)
app.add_middleware(OriginCheck)
@app.exception_handler(errors.ForeignKeyViolation)
async def bad_reference(request,exc):return JSONResponse({'detail':'選取的資料已不存在，請重新整理。'},status_code=400)
@app.exception_handler(errors.UniqueViolation)
async def duplicate(request,exc):return JSONResponse({'detail':'資料已存在，請重新確認。'},status_code=409)
def user(request,required=True,admin=False):
 token=request.cookies.get('buganle_session','')
 with pool.connection() as c:
  u=c.execute("SELECT a.user_id,a.username,a.display_name,EXISTS(SELECT 1 FROM user_role r WHERE r.user_id=a.user_id AND r.role='Admin') AS admin FROM app_session s JOIN user_account a USING(user_id) WHERE s.token_hash=%s AND s.expires_at>now()",(hashlib.sha256(token.encode()).hexdigest(),)).fetchone() if token else None
 if required and not u:raise HTTPException(401,'請先登入。')
 if admin and not (u and u['admin']):raise HTTPException(403,'這項功能需要營運管理員權限。')
 return u
class Credentials(BaseModel):
 username:str=Field(min_length=3,max_length=80)
 password:str=Field(min_length=8,max_length=128)
 display_name:str=Field(default='',max_length=50)
@app.post('/api/register')
def register(body:Credentials,request:Request,response:Response):
 if len(body.username.strip())<3:raise HTTPException(400,'帳號至少需要三個字元。')
 name=body.display_name.strip() or body.username
 with pool.connection() as c:
  u=c.execute('INSERT INTO user_account(username,display_name,password_hash) VALUES(%s,%s,%s) RETURNING user_id',(body.username.strip().lower(),name,password_hash(body.password))).fetchone()
  c.execute("INSERT INTO user_role VALUES(%s,'User')",(u['user_id'],));c.execute('INSERT INTO career_profile(user_id) VALUES(%s)',(u['user_id'],))
 return login(body,request,response)
@app.post('/api/login')
def login(body:Credentials,request:Request,response:Response):
 with pool.connection() as c:
  u=c.execute('SELECT * FROM user_account WHERE username=%s',(body.username.strip().lower(),)).fetchone()
  if not u or not password_ok(body.password,u['password_hash']):raise HTTPException(401,'帳號或密碼不正確。')
  token=secrets.token_urlsafe(32)
  c.execute('DELETE FROM app_session WHERE expires_at<now()')
  c.execute('INSERT INTO app_session(token_hash,user_id) VALUES(%s,%s)',(hashlib.sha256(token.encode()).hexdigest(),u['user_id']))
  emit(c,'sign_in_completed',u['user_id'])
 response.set_cookie('buganle_session',token,httponly=True,samesite='lax',max_age=86400)
 return {'ok':True}
@app.post('/api/logout')
def logout(request:Request,response:Response):
 u=user(request,False)
 with pool.connection() as c:
  c.execute('DELETE FROM app_session WHERE token_hash=%s',(hashlib.sha256(request.cookies.get('buganle_session','').encode()).hexdigest(),))
  if u:emit(c,'signed_out',u['user_id'])
 response.delete_cookie('buganle_session');return {'ok':True}
@app.get('/api/me')
def me(request:Request):return {'user':user(request,False)}
@app.get('/api/health')
def health():
 with pool.connection() as c:count=c.execute('SELECT count(*) n FROM job').fetchone()['n']
 mongo.admin.command('ping');return {'ok':True,'postgresql':True,'mongodb':True,'jobs':count}
@app.get('/api/bootstrap')
def bootstrap():
 with pool.connection() as c:
  return {'manifest':c.execute('SELECT manifest FROM import_meta LIMIT 1').fetchone()['manifest'],
   'counts':c.execute("SELECT count(*) jobs,count(*) FILTER(WHERE status='active') active,count(DISTINCT company_id) companies FROM job").fetchone(),
   'companies':c.execute("SELECT c.*,count(j.job_id) FILTER(WHERE j.status='active') AS jobs FROM company c LEFT JOIN job j USING(company_id) GROUP BY c.company_id ORDER BY c.company_name").fetchall(),
   'skills':c.execute('SELECT * FROM skill ORDER BY skill_name').fetchall(),
   'roles':c.execute('SELECT * FROM occupation ORDER BY occupation_name').fetchall(),
   'cities':[x['city_name'] for x in c.execute('SELECT DISTINCT city_name FROM job_location ORDER BY city_name').fetchall()]}
def decorate(c,rows):
 if not rows:return rows
 ids=[r['job_id'] for r in rows]
 skills={};locations={}
 for x in c.execute('SELECT job_id,skill_id,skill_name FROM job_skill JOIN skill USING(skill_id) WHERE job_id=ANY(%s)',(ids,)).fetchall():skills.setdefault(x['job_id'],[]).append({'id':x['skill_id'],'name':x['skill_name']})
 for x in c.execute('SELECT * FROM job_location WHERE job_id=ANY(%s) ORDER BY city_name',(ids,)).fetchall():locations.setdefault(x['job_id'],[]).append(x['city_name'])
 for r in rows:r['skills']=skills.get(r['job_id'],[]);r['locations']=locations.get(r['job_id'],[])
 return rows
@app.get('/api/jobs')
def jobs(request:Request,q:str='',company:str='',job_type:str='',work_mode:str='',city:str='',view:str='all',page:int=1):
 if len(q)>120 or page<1 or page>10000:raise HTTPException(400,'查詢條件不正確。')
 u=user(request,False);uid=u['user_id'] if u else None
 clauses=[];params={'uid':uid,'q':'%'+q+'%','company':company,'type':job_type,'mode':work_mode,'city':city,'offset':(page-1)*24}
 if view in ['saved','hidden','followed','recommended'] and not u:raise HTTPException(401,'請先登入。')
 if view in ['saved','hidden']:clauses.append('p.state=%(view)s');params['view']=view
 elif view=='admin':user(request,admin=True)
 else:clauses.append("j.status='active'")
 if view in ['recommended','followed']:clauses.append("coalesce(p.state,'')<>'hidden'")
 if view=='followed':clauses.append('EXISTS(SELECT 1 FROM company_follow f WHERE f.company_id=j.company_id AND f.user_id=%(uid)s)')
 if q:clauses.append('(j.title ILIKE %(q)s OR c.company_name ILIKE %(q)s)')
 if company:clauses.append('j.company_id=%(company)s')
 if job_type:clauses.append('j.job_type=%(type)s')
 if work_mode:clauses.append('j.work_mode=%(mode)s')
 if city:clauses.append('EXISTS(SELECT 1 FROM job_location l WHERE l.job_id=j.job_id AND l.city_name=%(city)s)')
 with pool.connection() as c:
  profile=c.execute('SELECT * FROM career_profile WHERE user_id=%s',(uid,)).fetchone() if view=='recommended' else None
  if profile:
   if profile['preferred_work_mode']!='any':clauses.append('j.work_mode=%(preferred)s');params['preferred']=profile['preferred_work_mode']
   clauses.append('(NOT EXISTS(SELECT 1 FROM preferred_city WHERE user_id=%(uid)s) OR EXISTS(SELECT 1 FROM preferred_city pc JOIN job_location jl USING(city_name) WHERE pc.user_id=%(uid)s AND jl.job_id=j.job_id))')
  where=' AND '.join(clauses) or 'true'
  base=f"""SELECT j.job_id,j.company_id,c.company_name,j.title,j.job_type,j.work_mode,j.status,j.first_seen_at,j.revision,
  p.state,p.reason_code,
  (SELECT count(*) FROM job_skill js JOIN user_skill us USING(skill_id) WHERE js.job_id=j.job_id AND us.user_id=%(uid)s) AS matched,
  (SELECT count(*) FROM job_skill js WHERE js.job_id=j.job_id) AS required,
  EXISTS(SELECT 1 FROM job_role jr JOIN user_target_role ur USING(occupation_id) WHERE jr.job_id=j.job_id AND ur.user_id=%(uid)s) AS role_match
  FROM job j JOIN company c USING(company_id)
  LEFT JOIN job_preference p ON p.job_id=j.job_id AND p.user_id=%(uid)s WHERE {where}"""
  rank='first_seen_at DESC,job_id';eligibility='true'
  configured=False
  if view=='recommended':
   configured=c.execute('SELECT EXISTS(SELECT 1 FROM user_skill WHERE user_id=%s) OR EXISTS(SELECT 1 FROM user_target_role WHERE user_id=%s) configured',(uid,uid)).fetchone()['configured']
   if configured:eligibility='matched>0 OR role_match'
   rank='score DESC,first_seen_at DESC,job_id'
  scored=f"WITH candidates AS ({base}), scored AS (SELECT *,round(coalesce(matched::numeric/nullif(required,0),0)*60+CASE WHEN role_match THEN 30 ELSE 0 END,1) AS score FROM candidates WHERE {eligibility}) "
  total=c.execute(scored+'SELECT count(*) n FROM scored',params).fetchone()['n']
  rows=c.execute(scored+f'SELECT * FROM scored ORDER BY {rank} LIMIT 24 OFFSET %(offset)s',params).fetchall()
  if q:emit(c,'job_search',uid,keyword=q,company_id=company,job_type=job_type,results=total)
  return {'items':decorate(c,rows),'total':total,'page':page,'pages':max(1,(total+23)//24),'configured':configured}
@app.get('/api/job/{job_id:path}')
def job_detail(job_id:str,request:Request):
 u=user(request,False);uid=u['user_id'] if u else None
 with pool.connection() as c:
  row=c.execute('SELECT j.*,c.company_name,p.state,p.reason_code FROM job j JOIN company c USING(company_id) LEFT JOIN job_preference p ON p.job_id=j.job_id AND p.user_id=%s WHERE j.job_id=%s',(uid,job_id)).fetchone()
  if not row:raise HTTPException(404,'找不到職缺。')
  row=decorate(c,[row])[0];emit(c,'job_viewed',uid,job_id=job_id,company_id=row['company_id'])
  return row
class Feedback(BaseModel):
 action:str
 reason:str|None=None
@app.post('/api/preference/{job_id:path}')
def preference(job_id:str,body:Feedback,request:Request):
 u=user(request);uid=u['user_id']
 if body.action not in ['saved','hidden','unsaved','unhidden']:raise HTTPException(400,'操作不正確。')
 if body.action=='hidden' and body.reason not in ['wrong_role','wrong_skills','wrong_location','wrong_seniority','wrong_company','other']:raise HTTPException(400,'請選擇隱藏原因。')
 with pool.connection() as c:
  if not c.execute('SELECT 1 FROM job WHERE job_id=%s',(job_id,)).fetchone():raise HTTPException(404,'找不到職缺。')
  c.execute('SELECT pg_advisory_xact_lock(hashtextextended(%s,0))',(str(uid)+job_id,))
  old=c.execute('SELECT state,reason_code FROM job_preference WHERE user_id=%s AND job_id=%s',(uid,job_id)).fetchone()
  if body.action in ['saved','hidden']:
   reason=body.reason if body.action=='hidden' else None
   changed=not old or old['state']!=body.action or old['reason_code']!=reason
   c.execute('INSERT INTO job_preference(user_id,job_id,state,reason_code) VALUES(%s,%s,%s,%s) ON CONFLICT(user_id,job_id) DO UPDATE SET state=EXCLUDED.state,reason_code=EXCLUDED.reason_code,updated_at=clock_timestamp()',(uid,job_id,body.action,reason))
  else:
   expected='saved' if body.action=='unsaved' else 'hidden'
   changed=c.execute('DELETE FROM job_preference WHERE user_id=%s AND job_id=%s AND state=%s RETURNING state',(uid,job_id,expected)).fetchone() is not None
  if changed:emit(c,'job_'+body.action,uid,job_id=job_id,reason_code=body.reason if body.action=='hidden' else None)
  return {'state':c.execute('SELECT state FROM job_preference WHERE user_id=%s AND job_id=%s',(uid,job_id)).fetchone(),'changed':changed}
@app.post('/api/source/{job_id:path}')
def source_click(job_id:str,request:Request):
 u=user(request,False)
 with pool.connection() as c:
  row=c.execute('SELECT apply_url FROM job WHERE job_id=%s',(job_id,)).fetchone()
  if not row:raise HTTPException(404,'找不到職缺。')
  emit(c,'job_source_opened',u['user_id'] if u else None,job_id=job_id)
  return {'url':row['apply_url'] if urlparse(row['apply_url']).scheme in ['https','http'] else ''}
@app.get('/api/profile')
def profile(request:Request):
 u=user(request)
 with pool.connection() as c:
  row=c.execute('SELECT * FROM career_profile WHERE user_id=%s',(u['user_id'],)).fetchone()
  for key,table,column in [('skills','user_skill','skill_id'),('roles','user_target_role','occupation_id'),('cities','preferred_city','city_name')]:
   row[key]=[x[column] for x in c.execute(f'SELECT {column} FROM {table} WHERE user_id=%s ORDER BY {column}',(u['user_id'],)).fetchall()]
  return row
class ProfileUpdate(BaseModel):
 revision:int
 current_title:str=Field(max_length=100)
 experience_range:str=Field(max_length=30)
 preferred_work_mode:str
 skills:list[str]=Field(max_length=12)
 roles:list[str]=Field(max_length=5)
 cities:list[str]=Field(max_length=5)
@app.put('/api/profile')
def update_profile(body:ProfileUpdate,request:Request):
 u=user(request)
 if body.preferred_work_mode not in ['any','onsite','hybrid','remote']:raise HTTPException(400,'工作模式不正確。')
 if body.experience_range not in ['none','less_than_one','one_to_two','three_to_five','six_to_ten','more_than_ten']:raise HTTPException(400,'年資區間不正確。')
 with pool.connection() as c:
  row=c.execute('UPDATE career_profile SET current_title=%s,experience_range=%s,preferred_work_mode=%s,revision=revision+1,updated_at=clock_timestamp() WHERE user_id=%s AND revision=%s RETURNING revision',(body.current_title.strip(),body.experience_range,body.preferred_work_mode,u['user_id'],body.revision)).fetchone()
  if not row:raise HTTPException(409,'這份資料已在另一個畫面更新，請重新載入後再修改。')
  for table,column,values in [('user_skill','skill_id',body.skills),('user_target_role','occupation_id',body.roles),('preferred_city','city_name',body.cities)]:
   c.execute(f'DELETE FROM {table} WHERE user_id=%s',(u['user_id'],))
   for value in set(values):c.execute(f'INSERT INTO {table}(user_id,{column}) VALUES(%s,%s)',(u['user_id'],value))
  emit(c,'preferences_saved',u['user_id']);return row
@app.get('/api/follows')
def follows(request:Request):
 u=user(request)
 with pool.connection() as c:return [r['company_id'] for r in c.execute('SELECT company_id FROM company_follow WHERE user_id=%s',(u['user_id'],)).fetchall()]
class Follow(BaseModel):following:bool
@app.post('/api/follow/{company_id}')
def follow(company_id:str,body:Follow,request:Request):
 u=user(request)
 with pool.connection() as c:
  if body.following:changed=c.execute('INSERT INTO company_follow(user_id,company_id) VALUES(%s,%s) ON CONFLICT DO NOTHING RETURNING company_id',(u['user_id'],company_id)).fetchone()
  else:changed=c.execute('DELETE FROM company_follow WHERE user_id=%s AND company_id=%s RETURNING company_id',(u['user_id'],company_id)).fetchone()
  if changed:emit(c,'company_followed' if body.following else 'company_unfollowed',u['user_id'],company_id=company_id)
 return {'following':body.following}
class JobUpdate(BaseModel):
 revision:int
 title:str=Field(min_length=1,max_length=300)
 status:str
 job_type:str
 work_mode:str
@app.put('/api/admin/job/{job_id:path}')
def admin_job(job_id:str,body:JobUpdate,request:Request):
 u=user(request,admin=True)
 if not body.title.strip():raise HTTPException(400,'請填寫職缺名稱。')
 if body.status not in ['active','inactive'] or body.job_type not in ['regular','internship','other','unknown'] or body.work_mode not in ['onsite','hybrid','remote','unknown']:raise HTTPException(400,'職缺欄位不正確。')
 with pool.connection() as c:
  row=c.execute('UPDATE job SET title=%s,status=%s,job_type=%s,work_mode=%s,revision=revision+1 WHERE job_id=%s AND revision=%s RETURNING revision',(body.title.strip(),body.status,body.job_type,body.work_mode,job_id,body.revision)).fetchone()
  if not row:raise HTTPException(409,'職缺已更新，請重新載入。')
  emit(c,'job_updated',u['user_id'],job_id=job_id,status=body.status);return row
class NewJob(BaseModel):
 company_id:str
 title:str=Field(min_length=1,max_length=300)
 description:str=Field(min_length=1,max_length=30000)
 apply_url:str=Field(default='',max_length=2000)
 job_type:str='regular'
 work_mode:str='unknown'
@app.post('/api/admin/jobs')
def create_job(body:NewJob,request:Request):
 u=user(request,admin=True)
 if not body.title.strip() or not body.description.strip():raise HTTPException(400,'請填寫職缺名稱與工作說明。')
 if body.job_type not in ['regular','internship','other','unknown'] or body.work_mode not in ['onsite','hybrid','remote','unknown']:raise HTTPException(400,'職缺欄位不正確。')
 if body.apply_url and urlparse(body.apply_url).scheme not in ['http','https']:raise HTTPException(400,'請填入 http 或 https 網址。')
 key='manual:'+str(uuid.uuid4())
 with pool.connection() as c:
  c.execute("INSERT INTO job(job_id,company_id,source_key,source_job_id,title,description,apply_url,job_type,work_mode,experience_level,status,first_seen_at,last_seen_at) VALUES(%s,%s,'manual',%s,%s,%s,%s,%s,%s,'unknown','active',now(),now())",(key,body.company_id,key,body.title.strip(),body.description,body.apply_url,body.job_type,body.work_mode))
  emit(c,'job_created',u['user_id'],job_id=key)
 return {'job_id':key}
@app.get('/api/admin/analytics')
def analytics(request:Request):
 user(request,admin=True)
 with pool.connection() as c:
  tables=['user_account','user_role','career_profile','company','job','job_location','skill','occupation','job_skill','job_role','user_skill','user_target_role','preferred_city','job_preference','company_follow','event_outbox']
  counts={t:c.execute(f'SELECT count(*) n FROM {t}').fetchone()['n'] for t in tables}
  companies=c.execute("SELECT c.company_name,count(j.job_id) FILTER(WHERE j.status='active') AS active_jobs,count(j.job_id) FILTER(WHERE j.status='inactive') AS inactive_jobs FROM company c LEFT JOIN job j USING(company_id) GROUP BY c.company_id ORDER BY active_jobs DESC LIMIT 10").fetchall()
  reasons=c.execute("SELECT reason_code,count(*) AS count,count(DISTINCT user_id) AS users FROM job_preference WHERE state='hidden' GROUP BY reason_code ORDER BY count DESC").fetchall()
  skills=c.execute("SELECT s.skill_name,count(DISTINCT j.job_id) AS jobs FROM skill s JOIN job_skill js USING(skill_id) JOIN job j USING(job_id) WHERE j.status='active' GROUP BY s.skill_id ORDER BY jobs DESC LIMIT 10").fetchall()
  inactive=c.execute("SELECT c.company_name,count(DISTINCT j.job_id) AS jobs,count(p.user_id) AS saves FROM company c JOIN job j USING(company_id) JOIN job_preference p ON p.job_id=j.job_id AND p.state='saved' WHERE j.status='inactive' GROUP BY c.company_id ORDER BY saves DESC").fetchall()
  pending=c.execute('SELECT count(*) n FROM event_outbox WHERE delivered_at IS NULL').fetchone()['n']
 try:
  behavior=list(events.aggregate([{'$group':{'_id':'$event','count':{'$sum':1},'people':{'$addToSet':'$person_id'}}},{'$sort':{'count':-1}}]))
  for r in behavior:r['people']=len([x for x in r['people'] if x is not None])
  mongo_count=events.count_documents({})
 except Exception:behavior=[];mongo_count=None
 return {'counts':counts,'companies':companies,'hidden_reasons':reasons,'skills':skills,'inactive_saves':inactive,'behavior':behavior,'mongo_events':mongo_count,'pending_events':pending}
@app.post('/api/admin/benchmark')
def benchmark(request:Request):
 user(request,admin=True)
 with pool.connection() as c:
  company=c.execute("SELECT company_id FROM job WHERE status='active' GROUP BY company_id ORDER BY count(*) DESC LIMIT 1").fetchone()['company_id']
  c.execute('CREATE TEMP TABLE bench_jobs ON COMMIT DROP AS SELECT job_id,company_id,status,first_seen_at,title FROM job')
  c.execute('ANALYZE bench_jobs')
  query="SELECT job_id,title FROM bench_jobs WHERE company_id=%s AND status='active' ORDER BY first_seen_at DESC,job_id LIMIT 20"
  before_result=c.execute(query,(company,)).fetchall();before=[];after=[]
  for _ in range(5):before.append(c.execute('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+query,(company,)).fetchone()['QUERY PLAN'][0])
  c.execute("CREATE INDEX bench_company_seen ON bench_jobs(company_id,first_seen_at DESC,job_id) WHERE status='active'")
  c.execute('ANALYZE bench_jobs')
  after_result=c.execute(query,(company,)).fetchall()
  for _ in range(5):after.append(c.execute('EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON) '+query,(company,)).fetchone()['QUERY PLAN'][0])
  return {'rows':c.execute('SELECT count(*) n FROM bench_jobs').fetchone()['n'],'company_id':company,'same_results':before_result==after_result,'before_ms':statistics.median(x['Execution Time'] for x in before),'after_ms':statistics.median(x['Execution Time'] for x in after),'before_plan':before[-1],'after_plan':after[-1],'query':query,'index_sql':"CREATE INDEX ON bench_jobs(company_id,first_seen_at DESC,job_id) WHERE status='active'"}
@app.get('/api/admin/sql')
def sql_catalog(request:Request):
 user(request,admin=True)
 return {'sql':(ROOT/'app/queries.sql').read_text()}
app.mount('/static',StaticFiles(directory=ROOT/'static'),name='static')
@app.get('/')
def index():return FileResponse(ROOT/'web-dist/index.html')

@app.delete('/api/account')
def delete_local_account(request:Request,response:Response):
 u=user(request)
 if u['username'] in ['student','student2','admin']:raise HTTPException(400,'內建展示帳號保留供課程操作。')
 from store import connect
 with connect() as db:
  owner='user:'+str(u['user_id'])
  for table in ['job_sets','documents','resume_credits','local_credit_grants','ai_usage']:
   db.execute(f'DELETE FROM {table} WHERE owner=?',(owner,))
 with pool.connection() as c:c.execute('DELETE FROM user_account WHERE user_id=%s',(u['user_id'],))
 response.delete_cookie('buganle_session');return {'ok':True}

@app.delete('/api/admin/job/{job_id:path}')
def delete_manual_job(job_id:str,request:Request):
 user(request,admin=True)
 with pool.connection() as c:
  row=c.execute("DELETE FROM job WHERE job_id=%s AND source_key='manual' RETURNING job_id",(job_id,)).fetchone()
  if not row:raise HTTPException(400,'官網快照職缺請使用下架功能，僅手動建立的職缺可實體刪除。')
 return {'ok':True}

from .compat import router as compatibility_router
app.include_router(compatibility_router)
from .resume_bridge import Forward
app.mount('/api/resume',Forward())
@app.get('/course-admin')
def course_admin():return FileResponse(ROOT/'static/index.html')
@app.get('/local-login')
def local_login():return FileResponse(ROOT/'static/local-login.html')
@app.get('/local-settings')
def local_settings():return FileResponse(ROOT/'static/local-settings.html')
@app.get('/{path:path}')
def original_website(path:str):
 root=(ROOT/'web-dist').resolve();relative=path.strip('/')
 for candidate in [root/relative,root/(relative+'.html'),root/relative/'index.html']:
  candidate=candidate.resolve()
  if candidate.is_relative_to(root) and candidate.is_file():return FileResponse(candidate)
 raise HTTPException(404,'找不到頁面。')
