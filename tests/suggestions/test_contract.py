"""The inbox branches on the exact 404 details of accept/dismiss. The frontend mirrors them in
frontend/src/lib/suggestions.ts; this keeps both sides equal. No DB."""

import re
from pathlib import Path

from app.suggestions import router

FRONTEND = (
    Path(__file__).resolve().parents[2] / "frontend" / "src" / "lib" / "suggestions.ts"
)


def _frontend_const(name: str) -> str:
    match = re.search(
        rf'^export const {name} = "([^"]*)";$', FRONTEND.read_text(), re.MULTILINE
    )
    assert match, f"{name} not found in {FRONTEND}"
    return match.group(1)


def test_suggestion_gone_matches_frontend():
    assert _frontend_const("SUGGESTION_GONE") == router.SUGGESTION_GONE


def test_application_gone_matches_frontend():
    assert _frontend_const("APPLICATION_GONE") == router.APPLICATION_GONE
