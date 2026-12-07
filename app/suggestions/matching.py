"""Which of the caller's applications a suggestion is about. Always filtered by `created_by`, so
another user's application never matches. The URL key is the stronger signal. For a status change
(match_application) two applications with the same URL attach nothing, with no fallback to company
and title; an accept that would create (tracked_application) links the oldest instead."""

import unicodedata
from typing import NamedTuple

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


# --- "might be the same": a flag only. Nothing here blocks, links or writes. ---------------------

# Legal and article words that do not tell two employers apart.
FILLER = {"inc", "incorporated", "corp", "corporation", "co", "company"}
FILLER |= {"ltd", "limited", "llc", "pte", "plc", "the"}


def _words(value: str) -> list[str]:
    value = unicodedata.normalize("NFKC", value).casefold()
    # "J.P." is "jp"; NFKC leaves the curly apostrophe (U+2019) alone
    value = value.replace(".", "").replace("'", "").replace("\u2019", "")
    return "".join(c if c.isalnum() else " " for c in value).split()


def company_words(company: str) -> frozenset[str]:
    return frozenset(_words(company)) - FILLER


def title_key(job_title: str) -> frozenset[str]:
    return frozenset(_words(job_title))  # word order is ignored; every word counts


class Index(NamedTuple):
    titles: dict  # title key -> [(id, company words, company, job_name)], oldest first
    urls: dict  # url key -> application, first (oldest) wins
    names: dict  # (lower(company), lower(job_name)) -> application, first wins


def _found(app_id: int, company: str, job_name: str) -> dict:
    return {"id": app_id, "company": company, "job_name": job_name}


def index_rows(rows) -> Index:
    """(id, company, job_name[, job_url_key]) rows, oldest first."""
    index = Index({}, {}, {})
    for app_id, company, job_name, *rest in rows:
        index.titles.setdefault(title_key(job_name), []).append(
            (app_id, company_words(company), company, job_name)
        )
        found = _found(app_id, company, job_name)
        if rest and rest[0]:
            index.urls.setdefault(rest[0], found)
        index.names.setdefault((company.lower(), job_name.lower()), found)
    return index


def near_index(db: Session, user_id: int) -> Index:
    """All of the caller's applications for exact_match and near_match, in one query and with no
    lock. ponytail: fetches every row (soft ceiling 2000; manual create is uncapped); filter on
    the title in SQL if it shows up in timings."""
    return index_rows(
        db.execute(
            select(
                JobApplication.id,
                JobApplication.company,
                JobApplication.job_name,
                JobApplication.job_url_key,
            )
            .where(JobApplication.created_by == user_id)
            .order_by(JobApplication.id)
        )
    )


def exact_match(
    index: Index, url_key: str | None, company: str, job_title: str
) -> dict | None:
    """The application an accept would link to (tracked_application's rule): the oldest with this
    URL key, else the oldest with this company and title (any case)."""
    found = index.urls.get(url_key) if url_key else None
    return found or index.names.get((company.lower(), job_title.lower()))


def near_match(index: Index, company: str, job_title: str) -> dict | None:
    """The oldest application with the same title words and a company whose words are equal to,
    or a subset of, these (either way). Exact matches (any case) are not near; see exact_match."""
    words = company_words(company)
    title = title_key(job_title)
    # lower(), not casefold(): it agrees with Postgres lower() for nearly all text (not Greek final
    # sigma or Turkish dotted I: Python lowercases 'ΟΔΟΣ' to 'οδος' and 'İ' to 'i̇'), so a row is
    # tracked or flagged.
    # A different job URL is not evidence of a different job (one posting has different URLs on
    # different boards), so near_match ignores the URL.
    exact = (company.lower(), job_title.lower())
    for app_id, other, other_company, other_name in index.titles.get(title, ()):
        # An empty set is a subset of everything, so it never matches.
        if (
            title
            and words
            and other
            and (words <= other or other <= words)
            and (other_company.lower(), other_name.lower()) != exact
        ):
            return _found(app_id, other_company, other_name)
    return None
