import asyncio
from decimal import Decimal
import httpx
import pytest
import ai_meter
import engine
import store

@pytest.fixture
def ledger(tmp_path, monkeypatch):
    monkeypatch.setattr(store, 'DB', tmp_path / 'usage.sqlite')
    store.initialize()
    return store

def test_cached_cost_and_isolated_operations(ledger):
    body = {'id':'response-test','model':'gpt-4.1-mini-2025-04-14','usage':{'prompt_tokens':2000,'prompt_tokens_details':{'cached_tokens':1024},'completion_tokens':100,'total_tokens':2100}}
    with ai_meter.operation('full_rewrite') as full:
        ai_meter.record('gpt-4.1-mini','rewrite',200,body)
        with ai_meter.operation('single_rewrite') as single:
            ai_meter.record('gpt-4.1-mini','rewrite',200,body)
        ai_meter.record('gpt-4.1-mini','score',200,body)
    with ledger.connect() as db:
        rows = list(db.execute('SELECT * FROM ai_call_usage ORDER BY created'))
    assert [r['operation_id'] for r in rows] == [full,single,full]
    assert Decimal(rows[0]['cost_usd']) == Decimal('0.0006528')
    assert rows[0]['total_tokens'] == 2100

def test_missing_usage_or_unknown_pricing_is_not_free(ledger):
    ai_meter.record('gpt-4.1-mini','rewrite',429,{})
    ai_meter.record('unknown-model','rewrite',200,{'usage':{'prompt_tokens':10,'completion_tokens':10,'total_tokens':20}})
    with ledger.connect() as db:
        rows = list(db.execute('SELECT * FROM ai_call_usage'))
    assert all(r['cost_usd'] is None for r in rows)
    assert rows[0]['prompt_tokens'] is None

def test_usage_survives_invalid_model_content(ledger, monkeypatch):
    real_client = httpx.AsyncClient
    def respond(request):
        return httpx.Response(200,json={'id':'real-response-format','model':'gpt-4.1-mini',
          'usage':{'prompt_tokens':100,'prompt_tokens_details':{'cached_tokens':0},'completion_tokens':20,'total_tokens':120},
          'choices':[{'message':{'content':'not json'}}]})
    monkeypatch.setattr(engine, 'ai_key', lambda:'test-key')
    monkeypatch.setattr(engine.httpx,'AsyncClient',lambda **kw:real_client(transport=httpx.MockTransport(respond),**kw))
    with pytest.raises(ValueError):
        asyncio.run(engine.ask('Tailor the resume',{}))
    with ledger.connect() as db:
        row=db.execute('SELECT * FROM ai_call_usage').fetchone()
    assert row['total_tokens']==120
    assert row['cost_usd']=='0.000072'

def test_network_failure_is_unknown_not_zero(ledger, monkeypatch):
    real_client = httpx.AsyncClient
    def respond(request):
        raise httpx.ReadTimeout('timeout', request=request)
    monkeypatch.setattr(engine,'ai_key',lambda:'test-key')
    monkeypatch.setattr(engine.httpx,'AsyncClient',lambda **kw:real_client(transport=httpx.MockTransport(respond),**kw))
    with pytest.raises(httpx.ReadTimeout):
        asyncio.run(engine.ask('Tailor the resume',{}))
    with ledger.connect() as db:
        row=db.execute('SELECT * FROM ai_call_usage').fetchone()
    assert row['http_status'] is None
    assert row['cost_usd'] is None

def test_luna_cache_writes_and_reasoning_are_billed_once(ledger):
    ai_meter.record('gpt-6-luna','rewrite',200,{'model':'gpt-6-luna','usage':{
        'prompt_tokens':1860,'completion_tokens':1161,'total_tokens':3021,
        'prompt_tokens_details':{'cached_tokens':0,'cache_write_tokens':1857},
        'completion_tokens_details':{'reasoning_tokens':547}}})
    with ledger.connect() as db:
        row=db.execute('SELECT * FROM ai_call_usage').fetchone()
    assert Decimal(row['cost_usd']) == Decimal('0.000812925')
    assert 'cache_write_tokens' in row['pricing']
