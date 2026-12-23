"""Which of the caller's applications a suggestion is about. Always filtered by `created_by`, so
another user's application never matches. The URL key is the stronger signal. For a status change
(match_application) two applications with the same URL attach nothing, with no fallback to company
and title; an accept that would create (tracked_application) links the oldest instead.

Company and title are compared by name_key: letter case, commas, a period at the end of a word and
extra spaces are ignored, nothing else."""

import unicodedata
from typing import NamedTuple

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.applications.models import JobApplication


def _plain(value: str) -> str:
    """Lowercase, commas as spaces, no period at the end of a word, single spaces. Inside a word
    nothing else changes: "C++", "C#", ".NET" and "J.P." keep what tells them apart."""
    words = (w.rstrip(".") for w in value.lower().replace(",", " ").split())
    return " ".join(w for w in words if w)


def name_key(company: str, job_title: str) -> tuple[str, str]:
    """The company and title an exact match compares. Python lower(), not casefold(), so "Straße"
    and "STRASSE" stay different here (near_match still flags them). The one rule for every
    "already tracked" check (accept, POST, inbox flag, import); there is no SQL copy of it, so it
    cannot drift."""
    return _plain(company), _plain(job_title)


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
    names: dict  # name_key -> [application], oldest first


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
        index.names.setdefault(name_key(company, job_name), []).append(found)
    return index


def near_index(db: Session, user_id: int) -> Index:
    """All of the caller's applications for exact_match and near_match, in one query and with no
    lock; tracked_application and match_application lock the ids they take from it.
    ponytail: fetches every row (soft ceiling 2000; manual create is uncapped); filter on the
    title in SQL if it shows up in timings."""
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
    URL key, else the oldest with this company and title (see name_key)."""
    found = index.urls.get(url_key) if url_key else None
    return found or next(iter(index.names.get(name_key(company, job_title), ())), None)


def near_match(index: Index, company: str, job_title: str) -> dict | None:
    """The oldest application with the same title words and a company whose words are equal to,
    or a subset of, these (either way). Exact matches (see name_key) are not near; see exact_match."""
    words = company_words(company)
    title = title_key(job_title)
    # A different job URL is not evidence of a different job (one posting has different URLs on
    # different boards), so near_match ignores the URL.
    exact = name_key(company, job_title)
    for app_id, other, other_company, other_name in index.titles.get(title, ()):
        # An empty set is a subset of everything, so it never matches.
        if (
            title
            and words
            and other
            and (words <= other or other <= words)
            and name_key(other_company, other_name) != exact
        ):
            return _found(app_id, other_company, other_name)
    return None


def _mine(user_id: int, *where):
    """The caller's application ids, oldest first, locked FOR KEY SHARE: an application delete
    cannot commit before the caller's FK update or INSERT."""
    return (
        select(JobApplication.id)
        .where(JobApplication.created_by == user_id, *where)
        .order_by(JobApplication.id)
        .with_for_update(read=True, key_share=True)
    )


def tracked_application(
    db: Session, user_id: int, url_key: str | None, company: str, job_title: str
) -> int | None:
    """The caller's oldest application with this URL key, else the oldest with this company and
    title (see name_key), or None. The names are read here, so the caller must already hold the
    user-row lock that serializes creating accepts: the second of two accepts of "X, Inc" and
    "X, Inc." then sees the first one's card. The ids found are locked by id, oldest first, and the
    answer is the first that still exists, so a twin deleted in between is skipped and a lone one
    gives None (the accept creates)."""
    mine = _mine(user_id).limit(1)
    found = (
        db.scalar(mine.where(JobApplication.job_url_key == url_key))
        if url_key
        else None
    )
    if found is not None:
        return found
    ids = [
        a["id"]
        for a in near_index(db, user_id).names.get(name_key(company, job_title), ())
    ]
    return db.scalar(mine.where(JobApplication.id.in_(ids))) if ids else None


def match_application(
    db: Session,
    user_id: int,
    index: Index,
    url_key: str | None,
    company: str,
    job_title: str,
) -> int | None:
    """The one application a status change is about, or None when there is none or more than one.
    `index` is the caller's near_index, read once per request after the user-row lock.

    The rows found are locked FOR KEY SHARE until the POST commits, so a concurrent application
    delete waits instead of committing between this match and the INSERT (whose FK check would then
    fail the whole batch); once the POST commits, the delete's ON DELETE SET NULL clears the new
    row. The count is of the rows that still exist when locked. Lock order: the POST holds the user
    row FOR NO KEY UPDATE, then these KEY SHARE locks; an application delete takes no user lock, so
    there is no cycle."""
    mine = _mine(user_id).limit(2)
    if url_key:
        ids = db.scalars(mine.where(JobApplication.job_url_key == url_key)).all()
        if ids:
            return ids[0] if len(ids) == 1 else None
    ids = [a["id"] for a in index.names.get(name_key(company, job_title), ())]
    ids = db.scalars(mine.where(JobApplication.id.in_(ids))).all() if ids else []
    return ids[0] if len(ids) == 1 else None
