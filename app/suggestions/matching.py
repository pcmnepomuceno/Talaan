"""Which of the caller's applications a suggestion is about. Always filtered by `created_by`, so
another user's application never matches. The URL key is the stronger signal. For a status change
(match_application) two applications with the same URL attach nothing, with no fallback to company
and title; an accept that would create (tracked_application) links the oldest instead."""

from sqlalchemy import and_, exists, func, or_, select
from sqlalchemy.orm import Session

from app.applications.models import JobApplication


def _same_job(company: str, job_title: str):
    return and_(
        func.lower(JobApplication.company) == func.lower(company),
        func.lower(JobApplication.job_name) == func.lower(job_title),
    )


def is_tracked(
    db: Session, user_id: int, url_key: str | None, company: str, job_title: str
) -> bool:
    """Does the user already have this job, by URL key or by company and title (any case)?"""
    same = _same_job(company, job_title)
    if url_key:
        same = or_(JobApplication.job_url_key == url_key, same)
    return db.scalar(select(exists().where(JobApplication.created_by == user_id, same)))


def tracked_application(
    db: Session, user_id: int, url_key: str | None, company: str, job_title: str
) -> int | None:
    """The caller's oldest application with this URL key, else the oldest with this company and
    title (any case), or None. Locked FOR KEY SHARE, so an application delete cannot commit before
    the accept's FK update; accept uses it to link instead of creating a duplicate."""
    mine = (
        select(JobApplication.id)
        .where(JobApplication.created_by == user_id)
        .order_by(JobApplication.id)
        .limit(1)
        .with_for_update(read=True, key_share=True)
    )
    found = (
        db.scalar(mine.where(JobApplication.job_url_key == url_key))
        if url_key
        else None
    )
    return (
        found
        if found is not None
        else db.scalar(mine.where(_same_job(company, job_title)))
    )


def match_application(
    db: Session, user_id: int, url_key: str | None, company: str, job_title: str
) -> int | None:
    """The one application a status change is about, or None when there is none or more than one.

    The rows found are locked FOR KEY SHARE until the POST commits, so a concurrent application
    delete waits instead of committing between this match and the INSERT (whose FK check would then
    fail the whole batch); once the POST commits, the delete's ON DELETE SET NULL clears the new
    row. Lock order: the POST holds the user row FOR NO KEY UPDATE, then these KEY SHARE locks; an
    application delete takes no user lock, so there is no cycle."""
    mine = (
        select(JobApplication.id)
        .where(JobApplication.created_by == user_id)
        .limit(2)
        .with_for_update(read=True, key_share=True)
    )
    if url_key:
        ids = db.scalars(mine.where(JobApplication.job_url_key == url_key)).all()
        if ids:
            return ids[0] if len(ids) == 1 else None
    ids = db.scalars(mine.where(_same_job(company, job_title))).all()
    return ids[0] if len(ids) == 1 else None
