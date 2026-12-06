"""The import prompt (frontend/src/lib/import-prompt.ts) names the CSV header and the status and
mode values the API accepts. This keeps both sides equal. No DB."""

import re
from pathlib import Path

from app.applications.models import ApplicationStatus, ModeOfWork
from app.imports.schemas import ImportRow

PROMPT = (
    Path(__file__).resolve().parents[2]
    / "frontend"
    / "src"
    / "lib"
    / "import-prompt.ts"
)


def _const(name: str) -> str:
    match = re.search(
        rf'^export const {name} = "([^"]*)";$', PROMPT.read_text(), re.MULTILINE
    )
    assert match, f"{name} not found in {PROMPT}"
    return match.group(1)


def test_status_list_matches_the_enum():
    assert _const("IMPORT_STATUS_LIST").split(",") == [
        s.value for s in ApplicationStatus
    ]


def test_mode_list_matches_the_enum():
    assert _const("IMPORT_MODE_LIST").split(",") == [m.value for m in ModeOfWork]


def test_header_is_the_import_row_fields():
    header = _const("IMPORT_HEADER").split(",")
    fields = set(ImportRow.model_fields) - {"allow_duplicate"}
    assert len(header) == len(set(header))
    assert set(header) == fields
