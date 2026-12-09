"""Verified tokens are reused briefly, never past the JWT's own expiry."""
import asyncio
import base64
import json
import time
import uuid
from types import SimpleNamespace

import httpx
import pytest

REAL_CLIENT = httpx.AsyncClient


def token(exp):
    payload = base64.urlsafe_b64encode(json.dumps({'exp': exp}).encode()).decode().rstrip('=')
    return f'header.{payload}.signature'


@pytest.fixture
def auth(monkeypatch):
    import app as service
    service._verified_tokens.clear()
    uid = str(uuid.uuid4())
    calls = []
    real = REAL_CLIENT

    def respond(request):
        calls.append(request.headers['authorization'])
        return httpx.Response(200, json={'id': uid})
    monkeypatch.setattr(service.httpx, 'AsyncClient', lambda **kw: real(transport=httpx.MockTransport(respond), **kw))
    yield service, uid, calls
    service._verified_tokens.clear()


def ask(service, value):
    request = SimpleNamespace(state=SimpleNamespace(), headers={'authorization': 'Bearer ' + value})
    return asyncio.run(service.owner(request))


def test_repeated_requests_verify_once(auth):
    service, uid, calls = auth
    value = token(time.time() + 3600)
    assert ask(service, value).endswith(uid)
    assert ask(service, value).endswith(uid)
    assert len(calls) == 1


def test_cache_expires(auth, monkeypatch):
    service, _, calls = auth
    value = token(time.time() + 3600)
    ask(service, value)
    clock = time.monotonic() + service.AUTH_CACHE_SECONDS + 1
    monkeypatch.setattr(service.time, 'monotonic', lambda: clock)
    ask(service, value)
    assert len(calls) == 2


def test_expired_jwt_is_not_cached(auth):
    service, _, calls = auth
    value = token(time.time() - 5)
    ask(service, value)
    ask(service, value)
    assert len(calls) == 2


def test_rejected_token_is_not_cached(auth, monkeypatch):
    service, _, _ = auth
    real = REAL_CLIENT
    monkeypatch.setattr(service.httpx, 'AsyncClient', lambda **kw: real(transport=httpx.MockTransport(lambda r: httpx.Response(401)), **kw))
    with pytest.raises(service.HTTPException):
        ask(service, token(time.time() + 3600))
    assert not service._verified_tokens


def test_listing_is_gzipped():
    from fastapi.testclient import TestClient
    from models import Document, Resume, Entry, Bullet
    import app as service
    client = TestClient(service.app, headers={'x-resume-preview-key': service.SECRET})
    client.get('/api/resume/health')
    text = 'Built and operated Python APIs for internal teams. ' * 40
    resume = Resume(name='Gzip Test', entries=[Entry(id='e', section='Projects', title='API', bullets=[Bullet(id='b', text=text[:500], source=text[:500])])])
    body = Document(base=resume, resume=resume, job={'description': 'Build APIs with Python and write automated tests for endpoints.'}).model_dump()
    assert client.post('/api/resume/documents', json=body).status_code == 200
    response = client.get('/api/resume/documents', headers={'accept-encoding': 'gzip'})
    assert response.headers.get('content-encoding') == 'gzip'
    assert response.json()[0]['document']['resume']['name'] == 'Gzip Test'
