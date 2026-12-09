from pathlib import Path
import os,hashlib,secrets,hmac,json,gzip,uuid
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb
from psycopg_pool import ConnectionPool
ROOT=Path(__file__).resolve().parents[1]
DSN=os.getenv('DATABASE_URL','postgresql://buganle:buganle-local@localhost:55489/buganle')
pool=ConnectionPool(DSN,min_size=2,max_size=8,open=False,kwargs={'row_factory':dict_row,'options':'-c search_path=buganle,public'})
def password_hash(password):
 salt=secrets.token_hex(16)
 return salt+':'+hashlib.pbkdf2_hmac('sha256',password.encode(),salt.encode(),240000).hex()
def password_ok(password,stored):
 salt,expected=stored.split(':',1)
 return hmac.compare_digest(expected,hashlib.pbkdf2_hmac('sha256',password.encode(),salt.encode(),240000).hex())
def emit(c,event,actor=None,**props):
 c.execute('INSERT INTO event_outbox(actor_id,event,properties) VALUES(%s,%s,%s)',(actor,event,Jsonb({**props,'app':'buganle_local','platform':'web','environment':'local'})))
def copy_rows(c,table,columns,rows):
 if not rows:return
 with c.cursor().copy(f'COPY {table} ({columns}) FROM STDIN') as cp:
  for row in rows:cp.write_row(row)
def initialize():
 with psycopg.connect(DSN) as c:
  c.execute((ROOT/'app/schema.sql').read_text())
  c.execute('SELECT pg_advisory_xact_lock(817061)')
  if c.execute("SELECT 1 FROM import_meta WHERE version='snapshot-v1'").fetchone():return
  with gzip.open(ROOT/'data/jobs.json.gz','rt',encoding='utf-8') as f:jobs=json.load(f)
  taxonomy=json.loads((ROOT/'data/taxonomy.json').read_text())
  features={x['job_id']:x for p in sorted((ROOT/'data').glob('features-*.json')) for x in json.loads(p.read_text())}
  companies={x['company_id']:x['company_name'] for x in jobs}
  skills={x['id']:x['label_zh'] for x in taxonomy if x['kind']=='skill'}
  roles={x['id']:x['label_zh'] for x in taxonomy if x['kind']=='role'}
  copy_rows(c,'company','company_id,company_name',list(companies.items()))
  copy_rows(c,'skill','skill_id,skill_name',list(skills.items()))
  copy_rows(c,'occupation','occupation_id,occupation_name',list(roles.items()))
  records=[];locations=set();js=set();jr=set()
  for j in jobs:
   p=j['payload'];source=p.get('source') or {}
   records.append((j['id'],j['company_id'],j['source_key'],str(source.get('job_id') or j['id']),p.get('title') or j['id'],p.get('description') or '',source.get('apply_url') or source.get('source_url') or '',j['job_type'],j['work_mode'],j['experience_level'],j['status'],j['posted_at'],j['first_seen_at'],j['last_seen_at']))
   for loc in p.get('locations') or []:
    city=loc.get('city') or loc.get('raw')
    if city:locations.add((j['id'],city))
   f=features.get(j['id'],{})
   js.update((j['id'],x) for x in f.get('skill_ids',[]) if x in skills)
   jr.update((j['id'],x) for x in f.get('role_ids',[]) if x in roles)
  copy_rows(c,'job','job_id,company_id,source_key,source_job_id,title,description,apply_url,job_type,work_mode,experience_level,status,posted_at,first_seen_at,last_seen_at',records)
  copy_rows(c,'job_location','job_id,city_name',sorted(locations))
  copy_rows(c,'job_skill','job_id,skill_id',sorted(js));copy_rows(c,'job_role','job_id,occupation_id',sorted(jr))
  for username,name,admin in [('student','使用者一',False),('student2','使用者二',False),('admin','營運管理員',True)]:
   uid=c.execute('INSERT INTO user_account(username,display_name,password_hash) VALUES(%s,%s,%s) RETURNING user_id',(username,name,password_hash('BuganleLocal!2026'))).fetchone()[0]
   c.execute("INSERT INTO user_role VALUES(%s,'User')",(uid,))
   if admin:c.execute("INSERT INTO user_role VALUES(%s,'Admin')",(uid,))
   c.execute('INSERT INTO career_profile(user_id) VALUES(%s)',(uid,))
  manifest=json.loads((ROOT/'data/manifest.json').read_text())
  manifest.update({'companies':len(companies),'skills':len(skills),'occupations':len(roles),'job_skill_rows':len(js),'job_role_rows':len(jr),'job_location_rows':len(locations),'feature_records':len(features)})
  c.execute("INSERT INTO import_meta VALUES('snapshot-v1',%s,now())",(Jsonb(manifest),))
  c.execute('ANALYZE')
