"""Bound streamed request bodies too; Content-Length is only an early check."""
from starlette.exceptions import HTTPException

MAX_BODY_BYTES = 11 * 1024 * 1024


class RequestBodyLimit:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'http':
            return await self.app(scope, receive, send)
        consumed = 0

        async def bounded_receive():
            nonlocal consumed
            message = await receive()
            if message['type'] == 'http.request':
                consumed += len(message.get('body', b''))
                if consumed > MAX_BODY_BYTES:
                    raise HTTPException(413, '上傳內容過大，PDF 上限為 10 MB。')
            return message

        await self.app(scope, bounded_receive, send)
