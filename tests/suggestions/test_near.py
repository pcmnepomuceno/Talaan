"""near_match: the pure "might be the same" rule. No database; synthetic data only."""

import pytest

from app.suggestions.matching import exact_match, index_rows, near_match


def near(existing, company, title="Backend Engineer"):
    """near_match for (company, title) against existing (company, title) pairs, ids from 1."""
    rows = [(i, c, j) for i, (c, j) in enumerate(existing, 1)]
    return near_match(index_rows(rows), company, title)


def found(app_id, company, job_name="Backend Engineer"):
    return {"id": app_id, "company": company, "job_name": job_name}


def test_legal_suffix_is_near():
    got = near([("Acme Inc", "Backend Engineer")], "Acme Corporation")
    assert got == found(1, "Acme Inc")


@pytest.mark.parametrize(
    "existing,new",
    [("Accenture", "Accenture Philippines"), ("Accenture Philippines", "Accenture")],
)
def test_subset_is_near(existing, new):
    got = near([(existing, "Backend Engineer")], new)
    assert got == found(1, existing)


def test_punctuation():
    got = near([("J.P. Morgan", "Backend Engineer")], "JP Morgan Chase")
    assert got == found(1, "J.P. Morgan")


@pytest.mark.parametrize("new", ["McDonald's", "McDonalds"])
def test_curly_apostrophe(new):
    got = near([("McDonald\u2019s", "Backend Engineer")], new)
    assert got == found(1, "McDonald\u2019s")


def test_reordered_title_is_near():
    got = near([("Acme", "Engineer, Backend")], "Acme")
    assert got == found(1, "Acme", "Engineer, Backend")


@pytest.mark.parametrize(
    "existing,new",
    [
        ("Backend Engineer", "Frontend Engineer"),
        ("Software Engineer", "Senior Software Engineer"),
        ("Senior Software Engineer", "Software Engineer"),
    ],
)
def test_different_title_not_near(existing, new):
    assert near([("Acme Inc", existing)], "Acme Corp", new) is None


@pytest.mark.parametrize(
    "existing,new", [("Acme", "The Company"), ("The Company", "Acme")]
)
def test_filler_only_company_never_matches(existing, new):
    assert near([(existing, "Backend Engineer")], new) is None


def test_wordless_title_never_matches():
    assert near([("Acme Inc", "---")], "Acme Corp", "???") is None


def test_exact_is_not_near():
    assert near([("ACME Inc", "backend engineer")], "Acme Inc") is None


def test_oldest_wins():
    existing = [
        ("Other", "Backend Engineer"),
        ("Acme Ltd", "Backend Engineer"),
        ("Acme LLC", "Backend Engineer"),
    ]
    assert near(existing, "Acme Corp") == found(2, "Acme Ltd")


def test_exactness_is_lower_like_the_sql_check():
    # lower('Straße') is 'straße', not 'strasse', so the exact match says "not tracked" here;
    # the casefolded words are equal, so this must be flagged as near.
    got = near([("Straße GmbH", "Backend Engineer")], "STRASSE GmbH")
    assert got == found(1, "Straße GmbH")


# --- exact_match: case, commas, word-ending periods and extra spaces do not tell jobs apart ------


def exact(existing, company, title="Backend Engineer"):
    rows = [(i, c, j) for i, (c, j) in enumerate(existing, 1)]
    return exact_match(index_rows(rows), None, company, title)


@pytest.mark.parametrize(
    "stored,new",
    [
        ("Webcast Technologies, Inc", "Webcast Technologies, Inc."),
        ("Webcast Technologies, Inc.", "Webcast Technologies, Inc"),
        ("Acme Corp.", "ACME corp"),
        ("Acme,Inc", "Acme, Inc."),
        ("  Acme   Inc ", "Acme Inc"),
        ("Acme\tInc", "Acme Inc"),
        ("Acme Inc..", "Acme Inc"),
    ],
)
def test_company_punctuation_and_spaces_are_exact(stored, new):
    assert exact([(stored, "Backend Engineer")], new) == found(1, stored)


@pytest.mark.parametrize(
    "stored,new",
    [
        ("Backend Engineer, Senior", "backend engineer senior."),
        ("Backend  Engineer", " Backend Engineer "),
        ("Sr. Engineer", "Sr Engineer"),
    ],
)
def test_title_punctuation_and_spaces_are_exact(stored, new):
    assert exact([("Acme", stored)], "Acme", new) == found(1, "Acme", stored)


@pytest.mark.parametrize(
    "stored,new",
    [
        ("C++", "C#"),
        ("C++", "C"),
        ("C#", "C"),
        (".NET", "NET"),
        ("Corp", "Corporation"),
        ("Acme Inc", "Acme Corp"),
        ("10,000 Co", "10000 Co"),
        ("J.P. Morgan", "JP Morgan"),
    ],
)
def test_different_companies_are_not_exact(stored, new):
    assert exact([(stored, "Backend Engineer")], new) is None


@pytest.mark.parametrize(
    "stored,new",
    [
        ("C++ Developer", "C# Developer"),
        ("Backend Engineer", "Frontend Engineer"),
        (".NET Developer", "NET Developer"),
    ],
)
def test_different_titles_are_not_exact(stored, new):
    assert exact([("Acme", stored)], "Acme", new) is None


def test_the_oldest_twin_is_the_exact_match():
    twins = [("X, Inc", "Dev"), ("X, Inc.", "Dev")]
    assert exact(twins, "X Inc", "Dev") == found(1, "X, Inc", "Dev")


def test_an_exact_pair_is_not_near():
    assert near([("Acme, Inc", "Backend Engineer")], "Acme, Inc.") is None
