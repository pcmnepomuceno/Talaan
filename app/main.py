"""FastAPI application entrypoint.

Run locally with:
    uvicorn app.main:app --reload
"""

import json

from fastapi import FastAPI, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from app import config, health, security
from app.applications import router as applications
from app.auth import admin_invites, api_tokens, invite_requests, password_resets
from app.auth import router as auth
from app.body_limit import BodyLimit
from app.export import router as export
from app.imports import restore
from app.imports import router as imports
from app.interviews import router as interviews
from app.suggestions import router as suggestions
from app.suggestions.router import MAX_ERRORS
from app.users import router as users

if config.PRODUCTION and (problems := config.production_problems()):
    # Fail fast at import (uvicorn exits) instead of serving with a dev-grade config.
    raise RuntimeError("Refusing to start in production: " + "; ".join(problems))

# Production serves no API docs: the Origin check trusts `Sec-Fetch-Site: same-origin`, so Swagger
# at /docs on the API's own origin could call every write route.
_docs_off = {"docs_url": None, "redoc_url": None, "openapi_url": None} if config.PRODUCTION else {}
app = FastAPI(title="Talaan", description="Job application tracker", **_docs_off)

# Registered first, so it is the innermost: the 403 below comes before its 413, which gets no-store.
app.add_middleware(BodyLimit)

# Registered before no_store so it sits inside it: its 403s still get Cache-Control: no-store.
app.middleware("http")(security.origin_check)


@app.middleware("http")
async def no_store(request: Request, call_next):
    """Every /api/v1 response (errors and /me included) must not be cached."""
    response = await call_next(request)
    if request.url.path.startswith("/api/v1"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    """FastAPI's 422 body with `input` always null: a submitted value (password, invite code,
    whole body) is never echoed. At most MAX_ERRORS: each unknown key is an error of its own, so a
    small body could ask for a response many times its size."""
    errors = [{**e, "input": None} for e in exc.errors()[:MAX_ERRORS]]
    content = {"detail": jsonable_encoder(errors)}
    try:
        return JSONResponse(content, status_code=422)
    # a lone surrogate left in loc or msg: write it as a \\udxxx escape
    except UnicodeEncodeError:
        return Response(
            json.dumps(content), status_code=422, media_type="application/json"
        )


app.include_router(health.router)
app.include_router(auth.router, prefix="/api/v1")
app.include_router(admin_invites.router, prefix="/api/v1")
app.include_router(password_resets.admin_router, prefix="/api/v1")
app.include_router(password_resets.router, prefix="/api/v1")
app.include_router(invite_requests.admin_router, prefix="/api/v1")
app.include_router(invite_requests.router, prefix="/api/v1")
app.include_router(api_tokens.router, prefix="/api/v1")
app.include_router(users.router, prefix="/api/v1")
app.include_router(interviews.router, prefix="/api/v1")
app.include_router(applications.router, prefix="/api/v1")
app.include_router(export.router, prefix="/api/v1")
app.include_router(suggestions.router, prefix="/api/v1")
app.include_router(imports.router, prefix="/api/v1")
app.include_router(restore.router, prefix="/api/v1")
