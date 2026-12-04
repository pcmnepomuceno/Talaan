import pytest
from sqlalchemy.exc import IntegrityError

from app.applications.models import ApplicationStatus, JobApplication, ModeOfWork
from app.suggestions.models import Suggestion, SuggestionStatus, SuggestionType
from app.users.models import User


def _suggestion(user_id, **kw):
    fields = {
        "user_id": user_id,
        "type": SuggestionType.NEW_APPLICATION,
        "company": "Acme",
        "job_title": "Dev",
        "source": "gmail_script",
        "source_key": "k" * 64,
    }
    return Suggestion(**(fields | kw))


def _add(db, s):
    db.add(s)
    db.flush()
    return s


def test_defaults(db, user):
    s = _add(db, _suggestion(user.id))
    db.refresh(s)
    assert s.status is SuggestionStatus.PENDING
    assert s.created_at is not None and s.decided_at is None


def test_unknown_source_rejected(db, user):
    with pytest.raises(IntegrityError, match="ck_suggestions_source"):
        _add(db, _suggestion(user.id, source="email"))


def test_rule_label_over_60_chars_rejected(db, user):
    _add(db, _suggestion(user.id, rule_label="x" * 60, source_key="a"))
    with pytest.raises(IntegrityError, match="ck_suggestions_rule_label_length"):
        _add(db, _suggestion(user.id, rule_label="x" * 61, source_key="b"))


def test_from_domain_over_100_chars_rejected(db, user):
    with pytest.raises(IntegrityError, match="ck_suggestions_from_domain_length"):
        _add(db, _suggestion(user.id, from_domain="x" * 101))


def test_source_key_unique_per_user(db, users):
    a, b = users
    _add(db, _suggestion(a.id))
    _add(db, _suggestion(b.id))  # same key, other user: allowed
    with pytest.raises(IntegrityError, match="uq_suggestions_user_source_key"):
        _add(db, _suggestion(a.id))


def test_deleting_user_deletes_their_suggestions(db, users):
    a_id, b_id = (u.id for u in users)
    _add(db, _suggestion(a_id))
    _add(db, _suggestion(b_id))
    db.query(User).filter(User.id == a_id).delete(synchronize_session=False)
    db.commit()
    assert db.query(Suggestion).filter_by(user_id=a_id).count() == 0
    assert db.query(Suggestion).filter_by(user_id=b_id).count() == 1


def test_deleting_application_sets_links_null(db, user):
    app_row = JobApplication(
        company="Acme",
        job_name="Dev",
        status=ApplicationStatus.APPLIED,
        mode_of_work=ModeOfWork.REMOTE,
        created_by=user.id,
    )
    db.add(app_row)
    db.flush()
    s = _add(
        db,
        _suggestion(
            user.id,
            type=SuggestionType.STATUS_CHANGE,
            proposed_status=ApplicationStatus.INTERVIEWING,
            application_id=app_row.id,
            accepted_application_id=app_row.id,
        ),
    )
    db.query(JobApplication).filter(JobApplication.id == app_row.id).delete(
        synchronize_session=False
    )
    db.commit()
    db.refresh(s)
    assert (s.application_id, s.accepted_application_id) == (None, None)
    assert s.proposed_status is ApplicationStatus.INTERVIEWING
