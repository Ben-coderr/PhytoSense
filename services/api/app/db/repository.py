"""
Read-only repository over the curated PhytoSense catalogue.

Single source of truth: data/curated/plants_v2.sqlite (normalised schema + FTS5).
Before this module the API served the legacy flat `plants.db` through SQLAlchemy
while the recommender read `plants_v2.sqlite` directly, so the two halves of the
app could disagree about what a plant was. Everything now reads one file.

The catalogue ships with the repository and is never written to at runtime, so
each call opens its own short-lived read-only connection. That keeps the module
free of session/thread plumbing and makes it safe under FastAPI's threadpool.
"""

from __future__ import annotations

import re
import sqlite3
import unicodedata
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterable, Iterator, Optional

from rapidfuzz import fuzz

# --- Database location ------------------------------------------------------

_HERE = Path(__file__).resolve()
# services/api/app/db/repository.py -> repo root is 4 parents up
_REPO_ROOT = _HERE.parents[4]

DB_PATH = _REPO_ROOT / "data" / "curated" / "plants_v2.sqlite"


class CatalogueUnavailable(RuntimeError):
    """Raised when the curated catalogue file is missing."""


@contextmanager
def _connect() -> Iterator[sqlite3.Connection]:
    """
    Open a read-only connection and always close it.

    Note `with sqlite3.connect(...)` alone would not do: that context manager
    commits or rolls back the transaction but leaves the connection open, which
    leaks a file handle per request.
    """
    if not DB_PATH.exists():
        raise CatalogueUnavailable(
            f"Curated catalogue not found at {DB_PATH}. "
            "Run: python3 data/pipelines/07_build_sqlite.py"
        )
    conn = sqlite3.connect(f"file:{DB_PATH}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row
    try:
        yield conn
    finally:
        conn.close()


# --- Text normalisation -----------------------------------------------------

_ARABIC_DIACRITICS = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")


def normalize(text: Optional[str]) -> str:
    """Fold case, accents and Arabic orthographic variants for comparison."""
    if not text:
        return ""
    text = _ARABIC_DIACRITICS.sub("", text)
    text = re.sub(r"[إأآٱ]", "ا", text)
    text = re.sub(r"[ىی]", "ي", text)
    text = text.replace("ة", "ه")
    decomposed = unicodedata.normalize("NFD", text)
    stripped = "".join(c for c in decomposed if unicodedata.category(c) != "Mn")
    return " ".join(re.sub(r"[^\w\s]", " ", stripped).split()).lower()


# --- Row shaping ------------------------------------------------------------

# The web and mobile clients were written against the legacy flat column names.
# Map the normalised schema onto those names so one storage change does not
# ripple through every client.
def _shape_plant(conn: sqlite3.Connection, row: sqlite3.Row) -> dict[str, Any]:
    plant_id = row["id"]
    names = {
        r["lang"]: r
        for r in conn.execute(
            # COALESCE: a NULL kind must still count as a primary name, and
            # `NULL != 'synonym'` is NULL (falsy) in SQL, which would drop it.
            "SELECT lang, name, notes FROM plant_name "
            "WHERE plant_id = ? AND COALESCE(kind, '') NOT IN ('synonym', 'alt_name')",
            (plant_id,),
        )
    }
    synonyms = [
        r["name"]
        for r in conn.execute(
            "SELECT name FROM plant_name WHERE plant_id = ? AND kind = 'alt_name'",
            (plant_id,),
        )
    ]
    compounds = [
        r["name"]
        for r in conn.execute(
            "SELECT c.name FROM plant_compound pc "
            "JOIN compound c ON c.id = pc.compound_id WHERE pc.plant_id = ? "
            "ORDER BY c.name",
            (plant_id,),
        )
    ]
    activities = [
        {
            "code": r["code"],
            "label_fr": r["label_fr"],
            "label_en": r["label_en"],
            "label_ar": r["label_ar"],
            # What the source study actually supports, replacing the old
            # hardcoded A/B/C/D grade that was 'C' on every row.
            "evidence_basis": r["evidence_basis"],
            "reported_strength": r["reported_strength"],
            "source_excerpt": r["source_excerpt"],
        }
        for r in conn.execute(
            "SELECT a.code, a.label_fr, a.label_en, a.label_ar, "
            "pa.evidence_basis, pa.reported_strength, pa.source_excerpt "
            "FROM plant_activity pa JOIN activity a ON a.id = pa.activity_id "
            "WHERE pa.plant_id = ? ORDER BY a.code",
            (plant_id,),
        )
    ]
    safety = [
        {
            "flag": r["flag"], "severity": r["severity"],
            "route": r["applies_to_route"], "note": r["note"], "basis": r["basis"],
        }
        for r in conn.execute(
            "SELECT flag, severity, applies_to_route, note, basis FROM safety_flag WHERE plant_id = ?",
            (plant_id,),
        )
    ]

    keys = row.keys()
    return {
        "id": plant_id,
        "scientific_name": row["accepted_name"],
        "accepted_name": row["accepted_name"],
        "synonyms": synonyms,
        "french_name": names["fr"]["name"] if "fr" in names else None,
        "french_notes": names["fr"]["notes"] if "fr" in names else None,
        "arabic_name": names["ar"]["name"] if "ar" in names else None,
        "arabic_notes": names["ar"]["notes"] if "ar" in names else None,
        "family": row["family"] or None,
        "genus": row["genus"] if "genus" in keys else None,
        "region": row["region"] or None,
        "part_used": row["part_used"] or None,
        "composition": row["composition_raw"] or None,
        "composition_tags": ", ".join(compounds) or None,
        "compounds": compounds,
        "biological_activity": row["activity_raw"] or None,
        "activity_tags": ", ".join(a["code"] for a in activities) or None,
        "activities": activities,
        "safety_flags": safety,
        "author": row["author"] if "author" in keys else None,
        "source_study": row["author"] if "author" in keys else None,
    }


# --- Queries ----------------------------------------------------------------

def count_plants() -> int:
    with _connect() as conn:
        return conn.execute("SELECT COUNT(*) FROM plant").fetchone()[0]


def list_plants(limit: int = 20, offset: int = 0) -> tuple[int, list[dict[str, Any]]]:
    with _connect() as conn:
        total = conn.execute("SELECT COUNT(*) FROM plant").fetchone()[0]
        rows = conn.execute(
            "SELECT * FROM plant ORDER BY accepted_name LIMIT ? OFFSET ?", (limit, offset)
        ).fetchall()
        return total, [_shape_plant(conn, r) for r in rows]


def get_plant(plant_id: int) -> Optional[dict[str, Any]]:
    with _connect() as conn:
        row = conn.execute("SELECT * FROM plant WHERE id = ?", (plant_id,)).fetchone()
        return _shape_plant(conn, row) if row else None


# Searching the prose columns by default made common French words behave like
# plant names: "table" hit a composition paragraph and returned Olea europaea.
# Name search stays on the name columns; prose is opt-in via `in_text`.
_NAME_COLUMNS = "{scientific_name french_name arabic_name synonyms}"
_TEXT_COLUMNS = "{composition activity}"


# Vernacular names are phrases ("mauve à petites fleurs"), so grammatical words
# occur inside the name columns. Without this list, searching "de la plante"
# matched a quarter of the catalogue on the token "de".
_STOPWORDS = {
    "de", "du", "des", "la", "le", "les", "un", "une", "et", "ou", "au", "aux",
    "a", "the", "of", "and", "in", "to", "plante", "plant", "herbe",
    "من", "في", "على", "الى", "عن", "هذه", "نبات", "نبتة", "عشبة",
}


def _tokenize(q: str) -> list[str]:
    tokens = [t for t in normalize(q).split() if len(t) >= 2]
    meaningful = [t for t in tokens if t not in _STOPWORDS]
    # A query made only of stopwords carries no searchable term.
    return meaningful


def _fts_query(tokens: list[str], columns: str, operator: str) -> str:
    """
    Build a safe FTS5 MATCH expression restricted to `columns`.

    User text is never interpolated raw: each token is quoted, which neutralises
    FTS operators (NEAR, OR, *, ^, -) that would otherwise be a syntax error or
    let a query reach beyond a simple term match.
    """
    if not tokens:
        return ""
    # Quote each token, then allow prefix matching so "thym" finds "thymus".
    return f" {operator} ".join(f'{columns} : "{t}"*' for t in tokens)


# Scorer choice matters more than the threshold here.
#
# `WRatio` applies partial matching, so a short query scores high against any
# longer string that contains a similar run of characters: "de la plante" scored
# 85 against "Plantago major L" and pulled in 25 unrelated plants.
#
#   _display_score  token_set_ratio - 100 when the query's words are contained
#                   in the name, which is what relevance means for a prefix hit
#                   like "thymus" -> "thymus ciliatus".
#   _typo_score     plain ratio - whole-string similarity only, so it catches
#                   "Nigela" -> "Nigella" without inventing loose matches.
def _display_score(q_norm: str, candidate_names: Iterable[Optional[str]]) -> float:
    best = 0.0
    for name in candidate_names:
        if name:
            best = max(best, fuzz.token_set_ratio(q_norm, normalize(name)))
    return best


def search_plants(
    q: str,
    limit: int = 25,
    fuzzy_threshold: float = 85.0,
    in_text: bool = False,
) -> list[dict[str, Any]]:
    """
    Search the catalogue by scientific, French or Arabic name.

    Full-text match first (exact and prefix tokens over the FTS5 index), then a
    deliberately tight fuzzy pass for typos. The previous implementation fuzzy
    matched every row at threshold 60, which returned seven plants for "table"
    and matched "xyzzy" to Syzygium; anything below `fuzzy_threshold` is now a
    genuine no-result rather than a plausible-looking wrong answer.

    `in_text=True` additionally searches composition and activity prose, for
    questions like "which plants contain thymol".
    """
    q = (q or "").strip()
    if len(q) < 2:
        return []

    q_norm = normalize(q)
    columns = f"{{{_NAME_COLUMNS.strip('{}')} {_TEXT_COLUMNS.strip('{}')}}}" if in_text else _NAME_COLUMNS
    tokens = _tokenize(q)
    found: dict[int, dict[str, Any]] = {}

    def _run_fts(conn: sqlite3.Connection, operator: str) -> list[sqlite3.Row]:
        expr = _fts_query(tokens, columns, operator)
        if not expr:
            return []
        try:
            return conn.execute(
                """
                SELECT p.*, bm25(plant_fts, 0.0, 10.0, 8.0, 8.0, 5.0, 1.0, 1.0) AS rank
                FROM plant_fts
                JOIN plant p ON p.id = plant_fts.plant_id
                WHERE plant_fts MATCH ?
                ORDER BY rank
                LIMIT ?
                """,
                (expr, limit),
            ).fetchall()
        except sqlite3.OperationalError:
            return []  # Malformed expression: fall through to the fuzzy pass.

    with _connect() as conn:
        if tokens:
            # Require every term first ("Thymus vulgaris" should not return
            # every Thymus plus every plant whose name contains "vulgaris"),
            # and only widen to "any term" when that finds nothing.
            rows = _run_fts(conn, "AND")
            match_type = "full_text"
            if not rows and len(tokens) > 1:
                rows = _run_fts(conn, "OR")
                # Nothing matched the whole query. These share only some terms,
                # so they are "related entries", not answers, and the UI must
                # not present them as though the plant was found.
                match_type = "partial"

            for row in rows:
                shaped = _shape_plant(conn, row)
                shaped["match_type"] = match_type
                shaped["similarity_score"] = round(
                    _display_score(
                        q_norm,
                        [shaped["scientific_name"], shaped["french_name"], shaped["arabic_name"], *shaped["synonyms"]],
                    ),
                    1,
                )
                found[row["id"]] = shaped

        if len(found) < limit:
            # Typo tolerance only. Names are short, so scanning them is cheap.
            name_rows = conn.execute(
                "SELECT plant_id, name FROM plant_name"
            ).fetchall()
            best_by_plant: dict[int, float] = {}
            for r in name_rows:
                # "partial" entries are rescored: a typo like "Nigela sativa"
                # reaches the fallback on its second word, and without this it
                # would stay labelled a weak match even though the name itself
                # is a near-exact hit.
                if found.get(r["plant_id"], {}).get("match_type") in ("full_text", "fuzzy"):
                    continue
                score = fuzz.ratio(q_norm, normalize(r["name"]))
                if score >= fuzzy_threshold:
                    best_by_plant[r["plant_id"]] = max(best_by_plant.get(r["plant_id"], 0.0), score)

            for plant_id, score in sorted(best_by_plant.items(), key=lambda kv: -kv[1]):
                if len(found) >= limit and plant_id not in found:
                    break
                row = conn.execute("SELECT * FROM plant WHERE id = ?", (plant_id,)).fetchone()
                if row:
                    shaped = _shape_plant(conn, row)
                    shaped["match_type"] = "fuzzy"
                    shaped["similarity_score"] = round(score, 1)
                    found[plant_id] = shaped

    order = {"full_text": 0, "fuzzy": 1, "partial": 2}
    results = list(found.values())
    results.sort(key=lambda p: (order.get(p["match_type"], 3), -p["similarity_score"]))
    return results[:limit]


def match_scientific_names(
    candidates: list[str], threshold: float = 88.0
) -> list[dict[str, Any]]:
    """
    Map externally supplied scientific names (e.g. from Pl@ntNet) onto catalogue
    entries. Used by photo identification, where a wrong local match is worse
    than reporting the species as absent from the catalogue.
    """
    if not candidates:
        return []

    norm_candidates = [(c, normalize(c)) for c in candidates if c]
    matched: dict[int, dict[str, Any]] = {}

    with _connect() as conn:
        rows = conn.execute(
            "SELECT plant_id, name FROM plant_name WHERE lang = 'la'"
        ).fetchall()
        best: dict[int, tuple[float, str]] = {}
        for r in rows:
            name_norm = normalize(r["name"])
            for original, cand_norm in norm_candidates:
                score = fuzz.token_set_ratio(cand_norm, name_norm)
                if score >= threshold and score > best.get(r["plant_id"], (0.0, ""))[0]:
                    best[r["plant_id"]] = (score, original)

        for plant_id, (score, original) in sorted(best.items(), key=lambda kv: -kv[1][0]):
            row = conn.execute("SELECT * FROM plant WHERE id = ?", (plant_id,)).fetchone()
            if row:
                shaped = _shape_plant(conn, row)
                shaped["similarity_score"] = round(score, 1)
                shaped["matched_against"] = original
                matched[plant_id] = shaped

    return list(matched.values())


def all_plants_with_context() -> list[dict[str, Any]]:
    """Every plant with compounds, activities and safety flags, for scoring."""
    with _connect() as conn:
        rows = conn.execute("SELECT * FROM plant ORDER BY id").fetchall()
        return [_shape_plant(conn, r) for r in rows]


def catalogue_stats() -> dict:
    """Counts the capabilities endpoint reports, so the figures shown in the
    UI are read from the database rather than written into the page."""
    with _connect() as conn:
        return {
            "activity_links": conn.execute("SELECT COUNT(*) FROM plant_activity").fetchone()[0],
            "safety_flags": conn.execute("SELECT COUNT(*) FROM safety_flag").fetchone()[0],
            "plants_without_activity": conn.execute(
                "SELECT COUNT(*) FROM plant WHERE id NOT IN (SELECT plant_id FROM plant_activity)"
            ).fetchone()[0],
            # The distributions below are what the landing page charts. They
            # are read here rather than written into the page so the figures
            # can never drift from the database.
            "activity_distribution": [
                {
                    "code": row["code"],
                    "label_fr": row["label_fr"],
                    "label_en": row["label_en"],
                    "label_ar": row["label_ar"],
                    "count": row["n"],
                }
                for row in conn.execute(
                    """
                    SELECT a.code, a.label_fr, a.label_en, a.label_ar, COUNT(*) AS n
                    FROM plant_activity pa
                    JOIN activity a ON a.id = pa.activity_id
                    GROUP BY a.code
                    ORDER BY n DESC
                    """
                ).fetchall()
            ],
            # in_vivo / in_vitro / unspecified. Most of this catalogue is not
            # clinically established, and the page says so with this figure.
            "evidence_basis": {
                row["evidence_basis"]: row["n"]
                for row in conn.execute(
                    """
                    SELECT evidence_basis, COUNT(*) AS n
                    FROM plant_activity
                    GROUP BY evidence_basis
                    """
                ).fetchall()
            },
            "family_distribution": [
                {"family": row["family"], "count": row["n"]}
                for row in conn.execute(
                    """
                    SELECT family, COUNT(*) AS n
                    FROM plant
                    WHERE family IS NOT NULL AND TRIM(family) != ''
                    GROUP BY family
                    ORDER BY n DESC
                    LIMIT 8
                    """
                ).fetchall()
            ],
        }
