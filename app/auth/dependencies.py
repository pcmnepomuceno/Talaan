from datetime import datetime, timezone

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session as DBSession

from app import config
from app.auth.cookies import read_session_token
from app.auth.models import Session
from app.auth.security import hash_session_token
from app.database import get_db
from app.users.models import User


def user_by_id(db: DBSession, user_id: int) -> User | None:
	"""The one user lookup for cookie and token auth. A user who may authenticate is one whose row
	exists; any future eligibility condition (disabled, unverified) goes here, for both paths."""
	return db.query(User).filter(User.id == user_id).first()


def get_current_user(
	request: Request,
	db: DBSession = Depends(get_db),
) -> User:
	session_token = read_session_token(request)
	session = None
	if session_token:
		session = (
			db.query(Session)
			.filter(Session.token_hash == hash_session_token(session_token))
			.first()
		)

	if session is None:
		raise HTTPException(
			status_code=status.HTTP_401_UNAUTHORIZED,
			detail="Not authenticated",
		)

	if session.expires_at <= datetime.now(timezone.utc):
		db.delete(session)
		db.commit()
		raise HTTPException(
			status_code=status.HTTP_401_UNAUTHORIZED,
			detail="Session expired",
		)

	user = user_by_id(db, session.user_id)
	if user is None:
		raise HTTPException(
			status_code=status.HTTP_401_UNAUTHORIZED,
			detail="Not authenticated",
		)

	return user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
	"""401 without a session (from get_current_user); 404 unless the user's current email is in
	ADMIN_EMAILS. The body is FastAPI's own unknown-route one, so the feature is not announced."""
	if not config.is_admin(current_user.email):
		raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not Found")
	return current_user
