"""Private API usage ledger: no CV text, prompts, contact details or credentials."""
import json
import time
import uuid
from contextlib import contextmanager
from contextvars import ContextVar
from decimal import Decimal
from store import connect

_current = ContextVar('resume_ai_operation', default=None)
# USD per million tokens; standard API pricing verified 2026-11-02.
RATES = {'gpt-4.1-mini': ('0.40', '0.10', '1.60'),
         'gpt-4.1-mini-2025-04-14': ('0.40', '0.10', '1.60'),
         'gpt-6-luna': ('0.10', '0.01', '0.50', '0.125')}
PRICE_SOURCE = 'https://developers.openai.com/api/docs/models/gpt-4.1-mini'

@contextmanager
def operation(kind):
    value = (str(uuid.uuid4()), kind)
    token = _current.set(value)
    try:
        yield value[0]
    finally:
        _current.reset(token)

def record(requested_model, phase, status, body):
    op_id, kind = _current.get() or (str(uuid.uuid4()), phase)
    usage = body.get('usage') or {}
    model = body.get('model') or requested_model
    prompt = usage.get('prompt_tokens')
    output = usage.get('completion_tokens')
    cached = (usage.get('prompt_tokens_details') or {}).get('cached_tokens')
    total = usage.get('total_tokens')
    writes = (usage.get('prompt_tokens_details') or {}).get('cache_write_tokens', 0)
    cost = None
    rates = RATES.get(model)
    # Missing usage is unknown, never a zero-cost success.
    if rates and all(type(v) is int and v >= 0 for v in (prompt, output, cached, writes)) and cached + writes <= prompt:
        a, b, c = map(Decimal, rates[:3])
        w = Decimal(rates[3]) if len(rates) > 3 else a
        cost = str(((prompt-cached-writes)*a + cached*b + writes*w + output*c) / Decimal(1000000))
    with connect() as db:
        db.execute('INSERT INTO ai_call_usage(id,operation_id,kind,phase,model,response_id,http_status,prompt_tokens,cached_tokens,completion_tokens,total_tokens,cost_usd,pricing,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
                   (str(uuid.uuid4()), op_id, kind, phase, model, body.get('id'), status,
                    prompt, cached, output, total, cost,
                    json.dumps({'rates_per_million': rates, 'source': 'https://developers.openai.com/api/docs/models/gpt-6-luna' if model == 'gpt-6-luna' else PRICE_SOURCE, 'checked': '2026-11-02', 'provider_usage': usage}) if rates else None, time.time()))
