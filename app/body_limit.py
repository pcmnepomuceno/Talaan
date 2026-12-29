"""Request body size limit. FastAPI reads and parses a JSON body before auth and the rate limits
run, so without a cap anyone could make the API hold a body of any size.

Every route gets DEFAULT_MAX_BODY without asking. A route that needs more takes the raw body
through `read_body` in a dependency, declared after its auth and rate limit."""

import re

from fastapi import HTTPException, Request
from starlette.datastructures import Headers

# The largest valid body our clients can send is an application, about 43 KB (DECISIONS.md 2026-12-29).
DEFAULT_MAX_BODY = 64 * 1024
_KEY = "talaan.max_body"  # this request's limit, in the ASGI scope
_LENGTH = re.compile(r"[0-9]{1,18}")  # int() raises on thousands of digits


def _too_large() -> HTTPException:
    return HTTPException(status_code=413, detail="Request body is too large.")


class BodyLimit:
    """Checks when a route reads the body, not when the request arrives: a 401 or 429 decided
    before that still comes first, and a route that reads no body is not affected. Must be the
    innermost middleware, so the 413 reaches FastAPI's exception handler."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        scope[_KEY] = DEFAULT_MAX_BODY
        length = Headers(scope=scope).get("content-length")
        seen = 0

        async def limited():
            nonlocal seen
            limit = scope[_KEY]
            if length is not None and not (
                _LENGTH.fullmatch(length) and int(length) <= limit
            ):
                raise _too_large()
            message = await receive()
            # Counted too: the header can be false or absent.
            seen += len(message.get("body", b""))
            if seen > limit:
                raise _too_large()
            return message

        await self.app(scope, limited, send)


async def read_body(request: Request, max_bytes: int) -> bytearray:
    """The raw body, at most `max_bytes` in place of the default. BodyLimit does the checking.
    Not `request.body()`: it keeps every chunk as its own object, about 60 times the size of a body
    sent in 2-byte chunks."""
    request.scope[_KEY] = max_bytes
    raw = bytearray()
    async for chunk in request.stream():
        raw += chunk
    return raw
