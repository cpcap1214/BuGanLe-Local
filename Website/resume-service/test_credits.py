import concurrent.futures
import uuid
import pytest
from fastapi import HTTPException
import os, tempfile, sys
if "app" not in sys.modules:
    os.environ["RESUME_DATA_DIR"] = tempfile.mkdtemp(prefix="credits-tests-")
import app
import credits
from store import connect, lock_owner

def charge(uid, kind='full', paid=False):
    with connect() as db:
        lock_owner(db, uid)
        return credits.reserve(db, uid, kind, paid)

def test_free_limits_independent_and_refund():
    uid=str(uuid.uuid4())
    token=charge(uid)
    with pytest.raises(HTTPException): charge(uid)
    for _ in range(5): charge(uid,'rewrite')
    with pytest.raises(HTTPException): charge(uid,'rewrite')
    credits.refund(token)
    charge(uid)

def test_paid_month_reset_and_free_never_resets(monkeypatch):
    uid=str(uuid.uuid4())
    monkeypatch.setattr(credits,'month',lambda:'2026-11')
    for _ in range(31): charge(uid,paid='pro')
    with pytest.raises(HTTPException): charge(uid,paid='pro')
    with pytest.raises(HTTPException): charge(uid,paid=False)
    monkeypatch.setattr(credits,'month',lambda:'2026-12')
    charge(uid,paid='pro')
    with connect() as db:
        b=credits.balance(db,uid,'pro')
        assert b['full']=={'free_remaining':0,'monthly_remaining':29}
    with pytest.raises(HTTPException): charge(uid,paid=False)

def test_concurrent_free_requests_only_one_wins():
    uid=str(uuid.uuid4())
    def attempt(_):
        try: charge(uid); return True
        except HTTPException: return False
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        assert sum(pool.map(attempt,range(8)))==1

def test_ledger_survives_cleanup():
    uid=str(uuid.uuid4());charge(uid)
    import worker
    worker.cleanup()
    with pytest.raises(HTTPException): charge(uid)

def test_failed_worker_refunds_reserved_credit():
    from test_resume import client
    from models import Document, Resume, Entry, Bullet
    import worker
    c=client()
    resume=Resume(entries=[Entry(id='e',section='Projects',title='Project',bullets=[Bullet(id='b',text='Built an API.',source='Built an API.')])])
    doc=Document(base=resume,resume=resume,job={'description':'Build Python APIs and collaborate with engineers. Write tests.'})
    record=c.post('/api/resume/documents',json=doc.model_dump()).json()
    tid=str(uuid.uuid4())
    with connect() as db:
        owner=db.execute('SELECT owner FROM documents WHERE id=?',(record['id'],)).fetchone()['owner']
        lock_owner(db,owner)
        credits.reserve(db,owner,'full',False,tid)
        db.execute("INSERT INTO tasks(id,owner,document_id,revision,kind,status,cache_key,snapshot,lease_token) VALUES(?,?,?,1,'tailor','running','x','invalid','lease')",(tid,owner,record['id']))
    worker.process({'id':tid,'lease_token':'lease','snapshot':'invalid','kind':'tailor'})
    charge(owner)

@pytest.mark.parametrize('body',[{}, {'is_ultra':'true'}])
def test_malformed_subscription_cannot_grant_credits(monkeypatch,body):
    import asyncio
    from types import SimpleNamespace
    class Client:
        async def __aenter__(self): return self
        async def __aexit__(self,*args): pass
        async def post(self,*args,**kwargs):
            return SimpleNamespace(raise_for_status=lambda:None,json=lambda:body)
    monkeypatch.setattr(credits,'MODE','production')
    monkeypatch.setattr(credits.httpx,'AsyncClient',lambda **kwargs:Client())
    with pytest.raises(HTTPException) as exc:
        asyncio.run(credits.tier(SimpleNamespace(headers={'authorization':'Bearer test'}),'https://test','key'))
    assert exc.value.status_code==503

def test_local_grant_is_account_scoped_and_refundable():
    uid = str(uuid.uuid4())
    other = str(uuid.uuid4())
    with connect() as db:
        db.execute('INSERT INTO local_credit_grants(owner,kind,amount) VALUES(?,?,?)', (uid, 'full', 99))
        assert credits.balance(db, uid, False)['full']['free_remaining'] == 100
        assert credits.balance(db, other, False)['full']['free_remaining'] == 1
        assert credits.balance(db, uid, False)['rewrite']['free_remaining'] == 5
    token = charge(uid)
    with connect() as db:
        assert credits.balance(db, uid, False)['full']['free_remaining'] == 99
    credits.refund(token)
    with connect() as db:
        assert credits.balance(db, uid, False)['full']['free_remaining'] == 100

def test_daily_override_only_applies_to_selected_local_account(monkeypatch):
    monkeypatch.setattr(app, 'AI_DAILY_LIMIT', 1)
    uid, other = str(uuid.uuid4()), str(uuid.uuid4())
    with connect() as db:
        db.execute('INSERT INTO local_credit_grants(owner,kind,amount) VALUES(?,?,?)', (uid, 'daily_limit', 3))
        for _ in range(3): app.consume_ai(db, uid)
        with pytest.raises(HTTPException): app.consume_ai(db, uid)
        app.consume_ai(db, other)
        with pytest.raises(HTTPException): app.consume_ai(db, other)
        assert credits.balance(db, uid, False)['full']['free_remaining'] == 1

@pytest.mark.parametrize('plan,full,rewrite',[('free',0,0),('pro',30,100),('ultra',100,500)])
def test_subscription_tier_monthly_limits(plan,full,rewrite):
    uid=str(uuid.uuid4())
    with connect() as db:
        b=credits.balance(db,uid,plan)
        assert b['full']['monthly_remaining']==full
        assert b['rewrite']['monthly_remaining']==rewrite
        assert b['tier']==plan
        assert b['is_ultra']==(plan=='ultra')
        assert b['is_pro']==(plan!='free')

def test_upgrade_and_downgrade_keep_month_usage():
    uid=str(uuid.uuid4())
    for _ in range(31): charge(uid,paid='pro')
    with connect() as db:
        assert credits.balance(db,uid,'ultra')['full']['monthly_remaining']==70
    charge(uid,paid='ultra')
    with connect() as db:
        assert credits.balance(db,uid,'pro')['full']['monthly_remaining']==0
        assert credits.balance(db,uid,'ultra')['full']['monthly_remaining']==69

@pytest.mark.parametrize('body,expected',[
    ({'is_pro':False,'is_ultra':False},'free'),
    ({'is_pro':True,'is_ultra':False},'pro'),
    ({'is_pro':True,'is_ultra':True},'ultra'),
])
def test_subscription_response_maps_tier(monkeypatch,body,expected):
    import asyncio
    from types import SimpleNamespace
    class Client:
        async def __aenter__(self): return self
        async def __aexit__(self,*args): pass
        async def post(self,*args,**kwargs):
            return SimpleNamespace(raise_for_status=lambda:None,json=lambda:body)
    monkeypatch.setattr(credits.httpx,'AsyncClient',lambda **kwargs:Client())
    assert asyncio.run(credits.tier(SimpleNamespace(headers={'authorization':'Bearer test'}),'https://test','key'))==expected
