"""Share audited translations across batch workers in the current service process."""
import asyncio
import hashlib
import json
import threading
import time
from concurrent.futures import Future
from contextlib import contextmanager
from contextvars import ContextVar

from english import english_resume

_scope = ContextVar('batch_translation_scope', default=None)
_lock = threading.Lock()
_translations = {}
TTL_SECONDS = 3600
MAX_ENTRIES = 64


class ProducerCancelled(Exception):
    """The worker producing a shared translation was cancelled, e.g. by its deadline."""


@contextmanager
def batch_scope(owner, batch_id):
    token = _scope.set((owner, batch_id) if batch_id else None)
    try:
        yield
    finally:
        _scope.reset(token)


async def prepare_resume(source, ask, model):
    scope = _scope.get()
    if scope is None:
        return await english_resume(source, ask)
    # Include all source fields, including IDs/provenance, so edits invalidate
    # reuse. Never share across accounts, batches or model configurations.
    digest = hashlib.sha256(json.dumps(source.model_dump(), sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    key = (*scope, model, digest)
    now = time.monotonic()
    with _lock:
        for old_key, (future, expires) in list(_translations.items()):
            if future.done() and expires <= now:
                del _translations[old_key]
        cached = _translations.get(key)
        producer = cached is None
        if cached:
            future = cached[0]
        else:
            # Evict completed entries only. In-flight translations must remain
            # discoverable by the other worker's separate asyncio event loop.
            while len(_translations) >= MAX_ENTRIES:
                victim = next((k for k, (f, _) in _translations.items() if f.done()), None)
                if victim is None:
                    break
                del _translations[victim]
            future = Future()
            _translations[key] = (future, float('inf'))
    if not producer:
        # A cancelled waiter must not cancel another worker's translation.
        try:
            result = await asyncio.shield(asyncio.wrap_future(future))
        except ProducerCancelled:
            # The producer's cancellation is not this task's failure: translate here.
            return await english_resume(source, ask)
        return result.model_copy(deep=True)
    try:
        result = await english_resume(source, ask)
    except BaseException as error:
        with _lock:
            _translations.pop(key, None)
            # Never hand CancelledError to another worker's event loop: it would look
            # like that task was cancelled and escape the worker's Exception handler.
            future.set_exception(ProducerCancelled() if isinstance(error, asyncio.CancelledError) else error)
        raise
    with _lock:
        _translations[key] = (future, time.monotonic() + TTL_SECONDS)
        future.set_result(result.model_copy(deep=True))
    return result
