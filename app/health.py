"""Health routes: /ping (no DB) and /health (SELECT 1). Unversioned, at the root.

/health is also served at /api/v1/health for the browser readiness gate, which can only reach
/api/* through the Next proxy."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database import get_db

router = APIRouter(tags=["health"])


@router.get("/ping")
def ping():
    return {"status": "ok"}


@router.get("/health")
@router.get("/api/v1/health")
def health(db: Session = Depends(get_db)):
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database unavailable")
    return {"status": "ok"}
