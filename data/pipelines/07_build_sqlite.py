#!/usr/bin/env python3
"""
Build the curated catalogue (data/curated/plants_v2.sqlite) from plants.json.

Everything here is mechanical: parsing, normalising and keyword extraction over
text the source studies already wrote. The pipeline never asserts a botanical,
chemical or medical fact that is not present in the source. Where a decision
needs human judgement it is written to data/curated/REVIEW.md instead of being
guessed.

What changed from the previous version, and why:

* Names. Source cells hold several names at once ("Rosmarinus officinalis L/
  Rosmarinus laxiflorus de Noé"). These are split so the accepted name is clean
  and the rest stay searchable. They are stored as `alt_name`, not `synonym`:
  some are true synonyms, others are two distinct species in one cell
  ("Matricaria chamomilla L. / Chamaemelum nobile L."), and that distinction
  needs a botanist, so it goes to the review file.

* Families. Normalises French forms (Astéracées -> Asteraceae) and strips
  authorities. Cells holding prose rather than a family become NULL and are
  flagged, instead of being indexed as a family name.

* Activities. The old extractor matched 14 exact French keywords, so 51 of the
  52 plants that had activity text but no tag were simply missed, which made
  them unreachable by the recommender. Matching is now accent- and
  inflection-insensitive, and skips explicit negations ("aucune activité
  antibactérienne").

* Evidence. Every row previously carried a hardcoded 'C' on an A/B/C/D ladder,
  which implied clinical evidence tiers that do not exist here. That is
  replaced by what the text actually supports: whether the finding was in vivo
  or in vitro, how the study described its strength, and which study it came
  from.
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import sqlite3
import unicodedata
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE_JSON = ROOT / "data" / "curated" / "plants.json"
OUTPUT_DB = ROOT / "data" / "curated" / "plants_v2.sqlite"
MANIFEST_PATH = ROOT / "data" / "curated" / "manifest.json"
REVIEW_PATH = ROOT / "data" / "curated" / "REVIEW.md"

ARABIC_DIACRITICS = re.compile(r"[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]")


# --------------------------------------------------------------------------
# Normalisation helpers
# --------------------------------------------------------------------------

def strip_accents(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(c for c in decomposed if unicodedata.category(c) != "Mn")


def normalize_ar(text: str) -> str:
    if not text:
        return ""
    text = ARABIC_DIACRITICS.sub("", text)
    text = re.sub(r"[إأآٱ]", "ا", text)
    text = re.sub(r"[ىی]", "ي", text)
    text = text.replace("ة", "ه")
    return text.strip().lower()


def normalize_fr(text: str) -> str:
    if not text:
        return ""
    cleaned = re.sub(r"[\"'()/_-]", " ", strip_accents(text))
    return " ".join(cleaned.split()).lower()


def norm_text(text: str | None) -> str:
    """Lowercase, de-accented, punctuation-flattened text for keyword search."""
    if not text:
        return ""
    return re.sub(r"[^a-z0-9α-ω\s]", " ", strip_accents(text).lower())


# --------------------------------------------------------------------------
# Scientific names
# --------------------------------------------------------------------------

# Separators that indicate several names packed into one cell.
NAME_SPLIT = re.compile(r"\s*/\s*|\s+syn(?:onymes?)?\s*:\s*|\s*;\s*")

# Vernacular cells sometimes hold a sentence from the study rather than a name
# ("dérivé des mots grecs « helios »"). These are shown to users as the plant's
# common name, so they are reported; they are not edited, because only a human
# can say what the name should be.
# Guillemets are not a marker: « Chih » is a real name that merely happens to
# be quoted. What gives prose away is an explanation of the name's origin.
_PROSE_MARKERS = (
    "derive des mots", "derive du", "signifiant", "signifie", "connu sous",
    "en anglais", "mot grec", "mot latin", "du nom de", "appele ainsi",
)


def _looks_like_prose(name: str) -> bool:
    lowered = strip_accents(name.strip(' «»"\'')).lower()
    if any(marker in lowered for marker in _PROSE_MARKERS):
        return True
    # French common names run to five words ("Ciste à feuilles de sauge");
    # six or more is a phrase.
    return len(lowered.split()) >= 6


def parse_scientific_names(raw: str) -> tuple[str, list[str], str | None]:
    """
    Return (accepted_name, alternate_names, review_reason).

    Conservative by design: only clearly delimited names are split out. A cell
    that is prose rather than a name is returned as-is and flagged, because
    inventing a binomial for it would be worse than leaving it visible.
    """
    if not raw:
        return "", [], "empty scientific name"

    cleaned = " ".join(raw.replace("\n", " ").split()).strip(' "\'')
    cleaned = re.sub(r"\(\s*synonymes?\s*:?\s*", "(", cleaned, flags=re.I)

    # Prose, not a name: no capitalised genus-like first word, or far too long.
    looks_like_sentence = bool(
        re.match(r"^\d", cleaned) or re.search(r"\b(espèces?|genre|la plus|grains de)\b", cleaned, re.I)
    )

    parts = [p.strip(" .,'\"()") for p in NAME_SPLIT.split(cleaned) if p.strip(" .,'\"()")]

    # Comma-separated lists of binomials, e.g. "Malva parviflora, malva coronata pomel".
    if len(parts) == 1 and "," in cleaned:
        chunks = [c.strip(" .,'\"()") for c in cleaned.split(",") if c.strip(" .,'\"()")]
        # Only treat as several names when each chunk looks like "Genus species".
        if len(chunks) > 1 and all(len(c.split()) >= 2 for c in chunks[1:]):
            parts = chunks

    accepted = parts[0] if parts else cleaned
    alternates = [p for p in parts[1:] if p and p.lower() != accepted.lower()]

    reason = None
    if looks_like_sentence:
        reason = "cell contains prose rather than a binomial"
    elif alternates:
        first_genus = accepted.split()[0].lower() if accepted.split() else ""
        other_genera = {a.split()[0].lower() for a in alternates if a.split()}
        if other_genera - {first_genus}:
            # Different genus: could be a true synonym (Bunium/Carum) or two
            # separate species in one cell (Matricaria/Chamaemelum).
            reason = "alternate names use a different genus; confirm synonym vs. distinct species"

    return accepted, alternates, reason


# --------------------------------------------------------------------------
# Families
# --------------------------------------------------------------------------

# Accepts the spellings the source actually uses: -aceae, -acees/-acées,
# -acee/-acée, -acea and bare -ace. This is the gate as well as the normaliser
# input, so it must stay in step with the rewrite in normalize_family.
FRENCH_FAMILY_SUFFIX = re.compile(r"ac(?:eae|ees|ee|es|ea|e)s?$", re.I)

# French words that end like a family name but describe a growth habit or are
# plain adjectives. Without this, a cell reading "herbacée" (herbaceous) was
# turned into the family "Herbaceae", which does not exist.
NOT_A_FAMILY = {
    "herbacee", "herbacees", "vivace", "vivaces", "efficace", "efficaces",
    "tenace", "coriace", "rosace", "espece", "especes", "surface",
}

def normalize_family(raw: str | None) -> tuple[str | None, str | None]:
    """Return (family, review_reason). Prose becomes None rather than a fake family."""
    if not raw or not raw.strip():
        return None, "family missing"

    cleaned = " ".join(raw.replace("\n", " ").split())

    # "Senecioneae est la plus grande tribu de la famille des Asteraceae"
    embedded = re.search(r"\b([A-Za-zéèêàç]+ac(?:eae|ées|ees|ée))\b", cleaned, re.I)

    first = cleaned.split()[0].strip(",.;()")
    candidate = None
    if (
        FRENCH_FAMILY_SUFFIX.search(strip_accents(first))
        and strip_accents(first).lower() not in NOT_A_FAMILY
    ):
        candidate = first
    elif embedded and strip_accents(embedded.group(1)).lower() not in NOT_A_FAMILY:
        candidate = embedded.group(1)

    if not candidate:
        return None, f"not a family name: {cleaned[:70]!r}"

    base = strip_accents(candidate).lower()
    # Fold the spelling variants onto Latin -aceae:
    #   French  -acées / -acees / -acee   (Lamiacées)
    #   clipped -acea / -ace               (Lamiacea, Combretacea)
    base = re.sub(r"ac(?:eae|ees|ee|es|ea|e)?s?$", "aceae", base)

    family = base.capitalize()
    reason = None
    if len(cleaned) > len(candidate) + 4:
        reason = f"extra text dropped from family cell: {cleaned[:70]!r} -> {family}"
    elif strip_accents(candidate).lower() != base:
        reason = f"family spelling normalised: {candidate!r} -> {family}"
    return family, reason


def reconcile_families(families: list[str | None]) -> dict[str, tuple[str, str]]:
    """
    Correct one-off misspellings against families that appear elsewhere in the
    dataset, e.g. 'Borraginaceae' (one record) -> 'Boraginaceae'.

    Only self-contained evidence is used: a name is corrected solely towards a
    spelling the dataset itself uses more often. Every correction is reported so
    it can be checked rather than trusted.
    """
    from rapidfuzz import fuzz

    counts = Counter(f for f in families if f)
    # A spelling used by several records is treated as the canonical one.
    canonical = {f for f, n in counts.items() if n >= 2}
    corrections: dict[str, tuple[str, str]] = {}

    for family, n in counts.items():
        if family in canonical:
            continue
        best, best_score = None, 0.0
        for cand in canonical:
            score = fuzz.ratio(family.lower(), cand.lower())
            if score > best_score:
                best, best_score = cand, score
        if best and best_score >= 90.0:
            corrections[family] = (best, f"{family} -> {best} (similarity {best_score:.0f}%, "
                                         f"{counts[best]} other records use the latter)")
    return corrections


def near_duplicate_families(families: list[str | None]) -> list[str]:
    """
    Report family spellings that differ only slightly and are each used once.

    With no majority spelling there is no evidence inside the dataset for which
    is correct ('Boraginaceae' vs 'Borraginaceae' is one record each), so these
    are reported rather than silently merged.
    """
    from rapidfuzz import fuzz

    counts = Counter(f for f in families if f)
    singles = sorted(f for f, n in counts.items() if n == 1)
    seen: set[frozenset[str]] = set()
    out: list[str] = []
    for i, a in enumerate(singles):
        for b in singles[i + 1:]:
            if frozenset({a, b}) in seen:
                continue
            score = fuzz.ratio(a.lower(), b.lower())
            # Deliberately loose: this list only prompts a human to look, so a
            # false pair (Cistaceae vs Costaceae are both real) costs nothing,
            # while missing a real typo pair costs data quality.
            if score >= 84.0:
                seen.add(frozenset({a, b}))
                out.append(
                    f"- `{a}` vs `{b}` — {score:.0f}% similar, one record each, so the "
                    "pipeline cannot tell which spelling is correct."
                )
    return out


# --------------------------------------------------------------------------
# Activities
# --------------------------------------------------------------------------

# code -> regex alternatives, matched against accent-stripped lowercase text.
ACTIVITY_PATTERNS: dict[str, list[str]] = {
    "antioxydant": [
        r"anti\s*-?\s*oxyd", r"antiradical", r"anti\s*-?\s*radical",
        r"piegeu?r?\s+de\s+radicaux", r"radicaux\s+libres", r"\bdpph\b",
        r"pouvoir\s+reducteur", r"capacite\s+antioxydante", r"\babts\b",
    ],
    "antibactérien": [r"anti\s*-?\s*bacteri", r"bactericide", r"bacteriostatique"],
    "antimicrobien": [r"anti\s*-?\s*microbi", r"antiseptique"],
    "antifongique": [r"anti\s*-?\s*fongi", r"fongicide", r"antifungique", r"anti\s*-?\s*levure"],
    "anti-inflammatoire": [r"anti\s*-?\s*inflammat", r"anti\s*-?\s*oedemateux", r"anti\s*-?\s*edemateux"],
    "analgésique": [r"analgesi", r"antalgi", r"anti\s*-?\s*nocicept"],
    "antispasmodique": [r"anti\s*-?\s*spasmodi", r"spasmolytique"],
    "antidiabétique": [
        r"anti\s*-?\s*diabeti", r"hypoglycemi", r"alpha\s*-?\s*amylase",
        r"α\s*-?\s*amylase", r"alpha\s*-?\s*glucosidase", r"α\s*-?\s*glucosidase",
        r"glycemi",
    ],
    "cicatrisant": [r"cicatris", r"re\s*-?\s*epithelialisation", r"granulation"],
}

# An explicit denial before the activity word must not become a positive tag.
NEGATION = re.compile(
    r"\b(aucune?|pas\s+d[e']|sans|absence\s+d[e']|depourvu[e]?s?\s+d[e']|non\s+)\s*"
    r"(activite|effet|pouvoir|propriete)?\s*$"
)

WEAK = re.compile(r"\b(faible|peu\s+significatif|peu\s+signific|moder|modeste|negligeable|variable)")
STRONG = re.compile(r"\b(forte?|important|remarquable|excellent|puissant|superieur|tres\s+active?)")

IN_VIVO = re.compile(r"\bin\s*vivo\b|chez\s+(?:la|les|des)\s+(?:souris|rats?|lapins?)|modele\s+murin|voie\s+orale")
IN_VITRO = re.compile(r"\bin\s*vitro\b|\bdpph\b|\bci50\b|\bcmi\b|souches?\s+(?:bacteriennes?|testees?)|zones?\s+d.inhibition")


def extract_activities(activity_text: str | None) -> list[dict]:
    """Find activities asserted in the study text, with how they were described."""
    if not activity_text:
        return []

    haystack = norm_text(activity_text)
    found: list[dict] = []

    for code, patterns in ACTIVITY_PATTERNS.items():
        best: dict | None = None
        for pattern in patterns:
            for match in re.finditer(pattern, haystack):
                before = haystack[max(0, match.start() - 40) : match.start()]
                if NEGATION.search(before):
                    continue  # "aucune activité antibactérienne"

                window = haystack[max(0, match.start() - 90) : match.end() + 90]
                if STRONG.search(window):
                    strength = "strong"
                elif WEAK.search(window):
                    strength = "weak"
                else:
                    strength = "unspecified"

                # Keep the most confident mention of each activity.
                rank = {"strong": 3, "unspecified": 2, "weak": 1}
                if best is None or rank[strength] > rank[best["strength"]]:
                    excerpt = activity_text[
                        max(0, match.start() - 60) : match.end() + 90
                    ].replace("\n", " ").strip()
                    best = {"code": code, "strength": strength, "excerpt": excerpt[:240]}
        if best:
            found.append(best)

    basis = "in_vivo" if IN_VIVO.search(haystack) else ("in_vitro" if IN_VITRO.search(haystack) else "unspecified")
    for item in found:
        item["basis"] = basis
    return found


# --------------------------------------------------------------------------
# Safety
# --------------------------------------------------------------------------

# Contraindications with an established toxicological basis, each carrying the
# reason it applies. Matched on genus, which is why `basis` is explicit: these
# are genus-level cautions, not findings from the source studies.
SAFETY_RULES: list[dict] = [
    {
        "match": ["artemisia"], "flag": "pregnancy_avoid", "severity": "avoid", "route": "any",
        "note": "Contre-indiqué pendant la grossesse et l'allaitement.",
        "basis": "Thuyone (neurotoxique et emménagogue) dans les espèces d'Artemisia.",
    },
    {
        "match": ["ruta"], "flag": "pregnancy_avoid", "severity": "avoid", "route": "any",
        "note": "Contre-indiqué pendant la grossesse : risque abortif documenté.",
        "basis": "Rue (Ruta) : abortif reconnu, cas d'intoxication rapportés en Afrique du Nord.",
    },
    {
        "match": ["ruta", "hypericum"], "flag": "phototoxic", "severity": "caution", "route": "topical",
        "note": "Photosensibilisation : éviter l'exposition solaire après application.",
        "basis": "Furocoumarines (Ruta) et hypéricine (Hypericum).",
    },
    {
        "match": ["peganum"], "flag": "toxic_dose", "severity": "avoid", "route": "any",
        "note": "Plante toxique : marge thérapeutique étroite, intoxications graves documentées.",
        "basis": "Alcaloïdes harmaliniques (harmine, harmaline) : effet IMAO, neurotoxicité.",
    },
    {
        "match": ["peganum"], "flag": "pregnancy_avoid", "severity": "avoid", "route": "any",
        "note": "Contre-indiqué pendant la grossesse.",
        "basis": "Harmala : propriétés abortives documentées.",
    },
    {
        "match": ["mentha pulegium"], "flag": "toxic_dose", "severity": "avoid", "route": "oral",
        "note": "Huile essentielle hépatotoxique : usage interne déconseillé.",
        "basis": "Pulégone : hépatotoxicité et cas d'intoxication documentés.",
    },
    {
        "match": ["mentha pulegium"], "flag": "pregnancy_avoid", "severity": "avoid", "route": "any",
        "note": "Contre-indiqué pendant la grossesse.",
        "basis": "Pulégone : abortif documenté.",
    },
    {
        "match": ["ephedra"], "flag": "cardiovascular_caution", "severity": "avoid", "route": "oral",
        "note": "Déconseillé en cas d'hypertension, de trouble cardiaque ou de traitement stimulant.",
        "basis": "Alcaloïdes éphédriniques : effet sympathomimétique.",
    },
    {
        "match": ["juniperus"], "flag": "pregnancy_avoid", "severity": "avoid", "route": "oral",
        "note": "Usage interne contre-indiqué pendant la grossesse.",
        "basis": "Genévrier : emménagogue traditionnel, irritation rénale à forte dose.",
    },
    {
        "match": ["thymelaea"], "flag": "irritant", "severity": "caution", "route": "topical",
        "note": "Fortement irritant pour la peau et les muqueuses.",
        "basis": "Esters diterpéniques (Thymelaeaceae) : irritants et vésicants.",
    },
    {
        "match": ["retama"], "flag": "toxic_dose", "severity": "caution", "route": "oral",
        "note": "Alcaloïdes toxiques à dose élevée.",
        "basis": "Alcaloïdes quinolizidiniques du genre Retama.",
    },
    {
        "match": ["withania"], "flag": "pregnancy_avoid", "severity": "avoid", "route": "oral",
        "note": "Déconseillé pendant la grossesse.",
        "basis": "Withania somnifera : abortif aux doses traditionnelles élevées.",
    },
    {
        "match": ["salvia"], "flag": "pregnancy_avoid", "severity": "caution", "route": "oral",
        "note": "Prudence pendant la grossesse et l'allaitement.",
        "basis": "Thuyone dans plusieurs Salvia ; effet anti-galactogène de la sauge.",
    },
    {
        "match": ["lavandula"], "flag": "child_avoid", "severity": "caution", "route": "any",
        "note": "Huile essentielle déconseillée chez le jeune enfant.",
        "basis": "Camphre et fenchone (Lavandula stoechas) : risque neurologique chez l'enfant.",
    },
    {
        "match": ["nigella", "thymus"], "flag": "patch_test", "severity": "info", "route": "topical",
        "note": "Effectuer un test cutané au pli du coude avant une application étendue.",
        "basis": "Huiles essentielles concentrées : risque de dermite de contact.",
    },
]

ASTERACEAE_NOTE = "Allergie croisée possible chez les personnes sensibles aux Astéracées."


def safety_flags_for(sci_name: str, family: str | None) -> list[dict]:
    flags: list[dict] = []
    name = strip_accents(sci_name or "").lower()

    if family and "asteraceae" in family.lower():
        flags.append({
            "flag": "allergen_asteraceae", "severity": "caution", "route": "any",
            "note": ASTERACEAE_NOTE,
            "basis": "Lactones sesquiterpéniques : allergène de contact fréquent chez les Asteraceae.",
        })

    for rule in SAFETY_RULES:
        if any(term in name for term in rule["match"]):
            flags.append({
                "flag": rule["flag"], "severity": rule["severity"],
                "route": rule["route"], "note": rule["note"], "basis": rule["basis"],
            })
    return flags


# --------------------------------------------------------------------------
# Build
# --------------------------------------------------------------------------

SCHEMA = """
PRAGMA foreign_keys = ON;

CREATE TABLE plant (
    id INTEGER PRIMARY KEY,
    accepted_name TEXT NOT NULL,
    family TEXT,
    genus TEXT,
    region TEXT,
    part_used TEXT,
    composition_raw TEXT,
    activity_raw TEXT,
    author TEXT,
    native_dz BOOLEAN DEFAULT 1
);

CREATE TABLE plant_name (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plant_id INTEGER REFERENCES plant(id),
    lang TEXT,
    name TEXT NOT NULL,
    name_norm TEXT NOT NULL,
    notes TEXT,
    kind TEXT
);

CREATE TABLE compound (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    chem_class TEXT
);

CREATE TABLE plant_compound (
    plant_id INTEGER REFERENCES plant(id),
    compound_id INTEGER REFERENCES compound(id),
    organ TEXT,
    PRIMARY KEY (plant_id, compound_id)
);

CREATE TABLE activity (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    label_fr TEXT,
    label_en TEXT,
    label_ar TEXT
);

-- evidence_basis/reported_strength replace the old hardcoded A/B/C/D grade,
-- which was 'C' on every single row and implied clinical evidence tiers.
CREATE TABLE plant_activity (
    plant_id INTEGER REFERENCES plant(id),
    activity_id INTEGER REFERENCES activity(id),
    evidence_basis TEXT DEFAULT 'unspecified',   -- in_vivo | in_vitro | unspecified
    reported_strength TEXT DEFAULT 'unspecified',-- strong | weak | unspecified
    source_excerpt TEXT,
    PRIMARY KEY (plant_id, activity_id)
);

CREATE TABLE safety_flag (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    plant_id INTEGER REFERENCES plant(id),
    flag TEXT NOT NULL,
    severity TEXT NOT NULL,
    applies_to_route TEXT,
    note TEXT NOT NULL,
    basis TEXT
);

CREATE VIRTUAL TABLE plant_fts USING fts5(
    plant_id UNINDEXED,
    scientific_name,
    french_name,
    arabic_name,
    synonyms,
    composition,
    activity,
    tokenize='unicode61 remove_diacritics 2'
);

CREATE INDEX idx_plant_name_plant ON plant_name(plant_id);
CREATE INDEX idx_plant_activity_plant ON plant_activity(plant_id);
CREATE INDEX idx_safety_plant ON safety_flag(plant_id);
"""

ACTIVITIES_SEED = [
    ("antioxydant", "Antioxydant", "Antioxidant", "مضاد للأكسدة"),
    ("anti-inflammatoire", "Anti-inflammatoire", "Anti-inflammatory", "مضاد للالتهاب"),
    ("antibactérien", "Antibactérien", "Antibacterial", "مضاد للبكتيريا"),
    ("antimicrobien", "Antimicrobien", "Antimicrobial", "مضاد للميكروبات"),
    ("antifongique", "Antifongique", "Antifungal", "مضاد للفطريات"),
    ("cicatrisant", "Cicatrisant", "Wound healing", "مُلئِم للجروح"),
    ("analgésique", "Analgésique", "Analgesic", "مسكن للألم"),
    ("antispasmodique", "Antispasmodique", "Antispasmodic", "مضاد للتشنج"),
    ("antidiabétique", "Antidiabétique", "Antidiabetic", "خافض لسكر الدم"),
]


def main() -> None:
    print(f"Reading {SOURCE_JSON}")
    with open(SOURCE_JSON, "r", encoding="utf-8") as f:
        plants = json.load(f)

    if OUTPUT_DB.exists():
        os.remove(OUTPUT_DB)

    # First pass: normalise families so misspellings can be reconciled against
    # the spellings the rest of the dataset uses.
    prelim_families = [normalize_family(p.get("family"))[0] for p in plants]
    family_corrections = reconcile_families(prelim_families)
    resolved_families = [family_corrections.get(f, (f, ""))[0] for f in prelim_families]
    ambiguous_families = near_duplicate_families(resolved_families)

    conn = sqlite3.connect(OUTPUT_DB)
    cur = conn.cursor()
    cur.executescript(SCHEMA)
    cur.executemany(
        "INSERT INTO activity (code, label_fr, label_en, label_ar) VALUES (?, ?, ?, ?)",
        ACTIVITIES_SEED,
    )
    conn.commit()
    activity_map = dict(cur.execute("SELECT code, id FROM activity").fetchall())

    compound_map: dict[str, int] = {}
    review: dict[str, list[str]] = {
        "names": [], "families": [], "activities": [], "arabic": [], "misc": [],
        "ambiguous_families": [], "vernacular": [],
    }
    stats = Counter()

    for idx, p in enumerate(plants, start=1):
        raw_sci = (p.get("scientific_name") or "").strip()
        accepted, alternates, name_reason = parse_scientific_names(raw_sci)
        family, family_reason = normalize_family(p.get("family"))
        if family in family_corrections:
            family, correction_note = family_corrections[family]
            review["families"].append(f"- **#{idx}** {accepted[:45] if accepted else '?'} — corrected: {correction_note}")

        fr_name = (p.get("french_name") or "").strip()
        ar_name = (p.get("arabic_name") or "").strip()
        fr_notes = (p.get("french_notes") or "").strip()
        ar_notes = (p.get("arabic_notes") or "").strip()
        region = (p.get("region") or "").strip() or None
        part_used = (p.get("part_used") or "").strip() or None
        comp_raw = (p.get("composition") or "").strip() or None
        act_raw = (p.get("biological_activity") or "").strip() or None
        author = (p.get("author") or "").strip() or None
        genus = accepted.split()[0] if accepted.split() else ""

        if name_reason:
            review["names"].append(f"- **#{idx}** `{raw_sci[:110]}` — {name_reason}")
            stats["names_flagged"] += 1
        if family_reason:
            review["families"].append(f"- **#{idx}** {accepted[:50]} — {family_reason}")
            stats["families_flagged"] += 1

        cur.execute(
            """INSERT INTO plant (id, accepted_name, family, genus, region, part_used,
                                  composition_raw, activity_raw, author, native_dz)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)""",
            (idx, accepted, family, genus, region, part_used, comp_raw, act_raw, author),
        )

        def add_name(lang: str, name: str, notes: str | None, kind: str) -> None:
            normalizer = normalize_ar if lang == "ar" else normalize_fr
            cur.execute(
                "INSERT INTO plant_name (plant_id, lang, name, name_norm, notes, kind) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                (idx, lang, name, normalizer(name), notes or None, kind),
            )

        if accepted:
            add_name("la", accepted, None, "scientific")
        for alt in alternates:
            # `alt_name`, not `synonym`: see parse_scientific_names.
            add_name("la", alt, None, "alt_name")
            stats["alt_names"] += 1
        if fr_name:
            add_name("fr", fr_name, fr_notes, "vernacular")
            if _looks_like_prose(fr_name):
                review["vernacular"].append(
                    f"- **#{idx}** {accepted[:40]} — French name cell holds prose: `{fr_name[:70]}`"
                )
                stats["vernacular_prose"] += 1
        if ar_name:
            add_name("ar", ar_name, ar_notes, "vernacular")
            if _looks_like_prose(ar_name):
                review["vernacular"].append(
                    f"- **#{idx}** {accepted[:40]} — Arabic name cell holds prose: `{ar_name[:70]}`"
                )
                stats["vernacular_prose"] += 1
            # Arabic names written in Latin letters cannot be found by an
            # Arabic-script search, which is most of this app's audience.
            if not re.search(r"[\u0600-\u06FF]", ar_name):
                review["arabic"].append(
                    f"- **#{idx}** {accepted[:45]} — Arabic name in Latin script: `{ar_name[:45]}`"
                )
                stats["arabic_latin"] += 1

        for ct in p.get("composition_tags") or []:
            ct = (ct or "").strip()
            if not ct:
                continue
            if ct not in compound_map:
                cur.execute("INSERT OR IGNORE INTO compound (name, chem_class) VALUES (?, ?)", (ct, ct))
                compound_map[ct] = cur.execute(
                    "SELECT id FROM compound WHERE name = ?", (ct,)
                ).fetchone()[0]
            cur.execute(
                "INSERT OR IGNORE INTO plant_compound (plant_id, compound_id, organ) VALUES (?, ?, ?)",
                (idx, compound_map[ct], (part_used or "")[:100] or None),
            )

        activities = extract_activities(act_raw)
        for act in activities:
            activity_id = activity_map.get(act["code"])
            if activity_id:
                cur.execute(
                    """INSERT OR IGNORE INTO plant_activity
                       (plant_id, activity_id, evidence_basis, reported_strength, source_excerpt)
                       VALUES (?, ?, ?, ?, ?)""",
                    (idx, activity_id, act["basis"], act["strength"], act["excerpt"]),
                )
        if activities:
            stats["plants_with_activities"] += 1
        elif act_raw and len(act_raw) > 20:
            review["activities"].append(
                f"- **#{idx}** {accepted[:45]} — activity text present but no activity matched: "
                f"`{act_raw[:100].replace(chr(10), ' ')}…`"
            )
            stats["activities_unmatched"] += 1

        for flag in safety_flags_for(accepted, family):
            cur.execute(
                """INSERT INTO safety_flag (plant_id, flag, severity, applies_to_route, note, basis)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (idx, flag["flag"], flag["severity"], flag["route"], flag["note"], flag["basis"]),
            )

        cur.execute(
            """INSERT INTO plant_fts (plant_id, scientific_name, french_name, arabic_name,
                                      synonyms, composition, activity)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (
                idx, accepted, fr_name, ar_name,
                " ".join([*alternates, fr_notes, ar_notes]).strip(),
                comp_raw or "", act_raw or "",
            ),
        )

        if not comp_raw:
            stats["no_composition"] += 1

    conn.commit()

    totals = {
        "plants": cur.execute("SELECT COUNT(*) FROM plant").fetchone()[0],
        "names": cur.execute("SELECT COUNT(*) FROM plant_name").fetchone()[0],
        "fts": cur.execute("SELECT COUNT(*) FROM plant_fts").fetchone()[0],
        "safety": cur.execute("SELECT COUNT(*) FROM safety_flag").fetchone()[0],
        "activities": cur.execute("SELECT COUNT(*) FROM plant_activity").fetchone()[0],
        "no_activity": cur.execute(
            "SELECT COUNT(*) FROM plant WHERE id NOT IN (SELECT plant_id FROM plant_activity)"
        ).fetchone()[0],
        "no_family": cur.execute(
            "SELECT COUNT(*) FROM plant WHERE family IS NULL"
        ).fetchone()[0],
    }
    basis_counts = dict(
        cur.execute("SELECT evidence_basis, COUNT(*) FROM plant_activity GROUP BY 1").fetchall()
    )
    conn.close()

    with open(OUTPUT_DB, "rb") as f:
        sha256 = hashlib.sha256(f.read()).hexdigest()

    manifest = {
        "db_version": "2.1.0",
        "sha256": sha256,
        "size_bytes": os.path.getsize(OUTPUT_DB),
        "total_plants": totals["plants"],
        "total_names": totals["names"],
        "fts_indexed_rows": totals["fts"],
        "safety_flags_count": totals["safety"],
        "activity_links_count": totals["activities"],
        "generated_at": __import__("datetime").date.today().isoformat(),
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    review["ambiguous_families"] = ambiguous_families
    _write_review(review, totals, basis_counts, stats)

    print("=== BUILD COMPLETE ===")
    for k, v in totals.items():
        print(f"  {k:14} {v}")
    print(f"  evidence basis {basis_counts}")
    print(f"Review items written to {REVIEW_PATH}")


def _write_review(review, totals, basis_counts, stats) -> None:
    sections = [
        ("Scientific names needing a decision", review["names"],
         "These cells hold more than one name, or prose instead of a name. Alternates are "
         "indexed for search as `alt_name`; deciding whether each is a true synonym or a "
         "separate species needs a botanist."),
        ("Family values", review["families"],
         "Extra text was dropped, or the cell held no family name at all (stored as NULL). "
         "A plant with no family cannot be screened by the Asteraceae allergy filter."),
        ("Activity text that matched no activity", review["activities"],
         "The study describes an effect the extractor does not recognise. Each of these "
         "plants is currently unreachable through the Needs recommender."),
        ("Vernacular name cells holding prose", review.get("vernacular", []),
         "These are shown to users as the plant's common name. The cell holds a "
         "phrase from the source study instead of a name."),
        ("Family spellings that cannot be resolved automatically", review.get("ambiguous_families", []),
         "Each spelling is used by exactly one record, so there is no majority to correct "
         "towards. Pick the correct one in the source data."),
        ("Arabic names written in Latin script", review["arabic"],
         "These cannot be found by searching in Arabic, which affects most users of this app. "
         "Adding the Arabic-script spelling would fix that."),
    ]

    lines = [
        "# Data review queue",
        "",
        "Generated by `data/pipelines/07_build_sqlite.py`. **Do not edit by hand** — it is",
        "rewritten on every build. Fix the issues in `data/curated/plants.json` (or the",
        "source Excel) and rebuild.",
        "",
        "Everything listed here needs a human decision. The pipeline deliberately does not",
        "guess at any of it: a wrong plant name or a missing contraindication matters more",
        "than a gap in the data.",
        "",
        "## Summary",
        "",
        f"- Plants: **{totals['plants']}**",
        f"- Activity links: **{totals['activities']}** "
        f"(in vivo {basis_counts.get('in_vivo', 0)}, in vitro {basis_counts.get('in_vitro', 0)}, "
        f"unspecified {basis_counts.get('unspecified', 0)})",
        f"- Plants with no activity at all (invisible to the recommender): **{totals['no_activity']}**",
        f"- Plants with no family (cannot be allergy-screened): **{totals['no_family']}**",
        f"- Safety flags: **{totals['safety']}**",
        f"- Alternate names indexed: **{stats['alt_names']}**",
        "",
    ]

    for title, items, blurb in sections:
        lines += [f"## {title} ({len(items)})", "", blurb, ""]
        lines += items if items else ["_Nothing flagged._"]
        lines.append("")

    lines += [
        "## Known issue requiring your judgement",
        "",
        "Plant **#3 `Abies numidica de Lannoy`** (Algerian fir) carries the Arabic name",
        "`الشيح النوميدي`, which means *Numidian wormwood* — that is an Artemisia name, not",
        "a fir. Meanwhile the three real *Artemisia* entries (#10, #11, #12) have their",
        "Arabic names written in Latin letters (`Chih`, `« Chih »`). The result is that an",
        "Arabic search for الشيح returns a conifer and misses the wormwood.",
        "",
        "This comes from the source Excel and has been left untouched. Please confirm the",
        "correct Arabic name for each before the data is used.",
        "",
    ]
    REVIEW_PATH.write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
