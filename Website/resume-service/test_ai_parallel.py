import asyncio
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

import pytest
import engine
import batch_translation as preparation
from models import Resume
from test_resume import doc, assessment_fixture


def test_rewrite_score_and_profile_overlap_but_audits_wait_for_generation(doc, monkeypatch):
    doc.single_content = True
    doc.resume.summary = 'Built Python APIs.'
    before = doc.model_dump()
    started = set()
    audited = set()

    async def run():
        ready = asyncio.Event()

        async def ask(prompt, data):
            if prompt.startswith('Tailor the resume'):
                branch = 'rewrite'
                response = {'bullets': [{'id': 'b1', 'text': 'Built 3 Python APIs.', 'reason': '清楚呈現成果'}], 'order': ['e1']}
            elif prompt.startswith('Evaluate the ORIGINAL'):
                branch = 'score'
                response = assessment_fixture()
            elif 'skill_groups' in data:
                branch = 'profile'
                response = {'skill_indices': [1, 0], 'summary': 'Built APIs using Python.'}
            else:
                assert started == {'rewrite', 'score', 'profile'}
                if prompt.startswith('Audit every'):
                    audited.add('rewrite')
                    return {'unsupported_ids': []}
                audited.add('profile')
                return {'supported': True}
            started.add(branch)
            if len(started) == 3:
                ready.set()
            await asyncio.wait_for(ready.wait(), 2)
            return response

        monkeypatch.setattr(engine, 'ask', ask)
        return await engine.tailor_batch(doc)

    result = asyncio.run(run())
    assert audited == {'rewrite', 'profile'}
    assert result.review_assessment is not None
    assert result.resume.skills == 'SQL, Python'
    assert result.resume.summary == 'Built APIs using Python.'
    assert result.review_original == doc.resume
    assert doc.model_dump() == before


def test_parallel_failure_cancels_and_drains_sibling_calls():
    async def run():
        started = asyncio.Event()
        stopped = asyncio.Event()

        async def slow():
            started.set()
            try:
                await asyncio.Event().wait()
            finally:
                stopped.set()

        async def fail():
            await started.wait()
            raise ValueError('audit failed')

        with pytest.raises(ValueError, match='audit failed'):
            await engine.parallel(slow(), fail())
        assert stopped.is_set()

    asyncio.run(run())


def test_batch_translation_shared_across_worker_threads_and_copies_are_isolated(monkeypatch):
    batch = str(uuid.uuid4())
    entered = threading.Event()
    release = threading.Event()
    calls = []
    waiter_attached = threading.Event()
    wrap_future = asyncio.wrap_future

    def tracked_future(future):
        result = wrap_future(future)
        waiter_attached.set()
        return result

    async def translate(source, ask):
        calls.append(source.summary)
        entered.set()
        assert await asyncio.to_thread(release.wait, 3)
        return Resume(summary='Built APIs.')

    monkeypatch.setattr(preparation, 'english_resume', translate)
    monkeypatch.setattr(preparation.asyncio, 'wrap_future', tracked_future)

    def worker():
        with preparation.batch_scope('owner', batch):
            return asyncio.run(preparation.prepare_resume(Resume(summary='建立 API。'), None, 'model'))

    with ThreadPoolExecutor(max_workers=2) as pool:
        first = pool.submit(worker)
        assert entered.wait(3)
        second = pool.submit(worker)
        assert waiter_attached.wait(3)
        release.set()
        a, b = first.result(3), second.result(3)
    a.summary = 'Changed by one job'
    assert b.summary == 'Built APIs.'
    assert worker().summary == 'Built APIs.'
    assert len(calls) == 1


def test_translation_cache_scopes_edits_models_expiry_and_failures(monkeypatch):
    batch = str(uuid.uuid4())
    calls = []
    fail = False
    clock = 0

    async def translate(source, ask):
        calls.append(source.summary)
        if fail:
            raise ValueError('translation failed')
        return source.model_copy(deep=True)

    monkeypatch.setattr(preparation, 'english_resume', translate)
    monkeypatch.setattr(preparation.time, 'monotonic', lambda: clock)

    async def get(owner='a', bid=batch, text='Original', model='model'):
        with preparation.batch_scope(owner, bid):
            return await preparation.prepare_resume(Resume(summary=text), None, model)

    async def run():
        nonlocal clock, fail
        await get()
        await get()
        assert len(calls) == 1
        await get(owner='b')
        await get(bid=batch + '-other')
        await get(text='Edited')
        await get(model='other-model')
        assert len(calls) == 5
        clock = preparation.TTL_SECONDS + 1
        await get()
        assert len(calls) == 6
        fail = True
        with pytest.raises(ValueError):
            await get(text='Retry')
        fail = False
        await get(text='Retry')
        assert len(calls) == 8

    asyncio.run(run())


def test_cancelled_translation_waiter_does_not_cancel_shared_work(monkeypatch):
    batch = str(uuid.uuid4())

    async def run():
        started = asyncio.Event()
        release = asyncio.Event()
        attached = asyncio.Event()
        wrap_future = asyncio.wrap_future

        def tracked_future(future):
            result = wrap_future(future)
            attached.set()
            return result

        async def translate(source, ask):
            started.set()
            await release.wait()
            return source.model_copy(deep=True)

        monkeypatch.setattr(preparation, 'english_resume', translate)
        monkeypatch.setattr(preparation.asyncio, 'wrap_future', tracked_future)
        with preparation.batch_scope('owner', batch):
            source = Resume(summary='Source')
            producer = asyncio.create_task(preparation.prepare_resume(source, None, 'model'))
            await started.wait()
            waiter = asyncio.create_task(preparation.prepare_resume(source, None, 'model'))
            await attached.wait()
            waiter.cancel()
            with pytest.raises(asyncio.CancelledError):
                await waiter
            release.set()
            assert (await producer).summary == 'Source'
            assert (await preparation.prepare_resume(source, None, 'model')).summary == 'Source'

    asyncio.run(run())


def test_batch_worker_reuses_translation_without_reparsing(doc, monkeypatch):
    import worker
    import app as service
    from test_resume import client
    from test_batch import setup, payload

    calls = []
    doc.resume.summary = '建立 API。'

    async def ask(prompt, data):
        calls.append(prompt)
        if prompt.startswith('Translate every'):
            return {'translations': {'summary': 'Built APIs.'}}
        if prompt.startswith('Audit every English'):
            return {'supported': True, 'unsupported_keys': []}
        if 'skill_groups' in data:
            return {'skill_indices': [0, 1], 'summary': 'Built APIs.'}
        if prompt.startswith('Check the proposed summary'):
            return {'supported': True}
        raise AssertionError('Batch processing must not parse the resume again')

    async def rewrite(source, instruction):
        return source.model_copy(deep=True)

    monkeypatch.setattr(engine, 'ask', ask)
    monkeypatch.setattr(engine, 'tailor', rewrite)
    c = client()
    setup(monkeypatch, c)
    assert c.post('/api/resume/batches', json=payload(doc)).status_code == 200
    for _ in range(2):
        # The AI pool claims tailor work; finished items queue PDFs for the render pool.
        task = worker.claim(worker.AI_KINDS)
        assert task is not None
        worker.process(task)
    items = c.get('/api/resume/batches').json()[0]['items']
    assert all(item['status'] == 'succeeded' for item in items)
    assert sum(p.startswith('Translate every') for p in calls) == 1
    assert sum(p.startswith('Audit every English') for p in calls) == 1
    for item in items:
        result = c.get('/api/resume/documents/' + item['id']).json()['document']
        assert result['resume']['summary'] == 'Built APIs.'
        assert result['review_original']['summary'] == '建立 API。'
