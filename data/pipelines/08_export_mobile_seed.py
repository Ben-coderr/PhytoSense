#!/usr/bin/env python3
"""
Export the curated catalogue for the mobile app to bundle offline.

The mobile app previously seeded itself from the raw `plants.json`, so it
carried the source's artefacts ('"Nigella sativa L."' with quotes, french_name
"nigrum") and had no activity or evidence data at all -- which is why its
offline recommender fell back to a hardcoded list of invented plants.

This exports the normalised data instead, so the offline recommender scores the
same catalogue, by the same rules, as the server.
"""

from __future__ import annotations

import json
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DB = ROOT / "data" / "curated" / "plants_v2.sqlite"
OUT = ROOT / "apps" / "mobile" / "src" / "lib" / "db" / "plants_seed.json"
ONTOLOGY_SRC = ROOT / "services" / "api" / "config" / "need_ontology.yaml"
ONTOLOGY_OUT = ROOT / "apps" / "mobile" / "src" / "lib" / "db" / "need_ontology.json"
CROPS_SRC = ROOT / "services" / "api" / "config" / "crop_params.yaml"
CROPS_OUT = ROOT / "apps" / "mobile" / "src" / "lib" / "db" / "crop_params.json"
DIAGNOSTIC_OUT = ROOT / "apps" / "mobile" / "src" / "lib" / "db" / "diagnostic_rules.json"


def main() -> None:
    conn = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)
    conn.row_factory = sqlite3.Row

    plants = []
    for row in conn.execute(
        "SELECT id, accepted_name, family, genus, region, part_used, "
        "composition_raw, activity_raw, author FROM plant ORDER BY id"
    ):
        pid = row["id"]

        names = {"fr": None, "ar": None, "alt": []}
        for n in conn.execute(
            "SELECT lang, name, kind FROM plant_name WHERE plant_id = ?", (pid,)
        ):
            if n["kind"] == "alt_name":
                names["alt"].append(n["name"])
            elif n["lang"] in ("fr", "ar"):
                names[n["lang"]] = names[n["lang"]] or n["name"]

        activities = [
            {
                "code": a["code"],
                "label_fr": a["label_fr"],
                "label_en": a["label_en"],
                "label_ar": a["label_ar"],
                "basis": a["evidence_basis"],
                "strength": a["reported_strength"],
                "excerpt": a["source_excerpt"],
            }
            for a in conn.execute(
                "SELECT ac.code, ac.label_fr, ac.label_en, ac.label_ar, "
                "pa.evidence_basis, pa.reported_strength, pa.source_excerpt "
                "FROM plant_activity pa JOIN activity ac ON ac.id = pa.activity_id "
                "WHERE pa.plant_id = ?",
                (pid,),
            )
        ]

        safety = [
            {
                "flag": s["flag"],
                "severity": s["severity"],
                "route": s["applies_to_route"],
                "note": s["note"],
                "basis": s["basis"],
            }
            for s in conn.execute(
                "SELECT flag, severity, applies_to_route, note, basis "
                "FROM safety_flag WHERE plant_id = ?",
                (pid,),
            )
        ]

        compounds = [
            c["name"]
            for c in conn.execute(
                "SELECT c.name FROM plant_compound pc JOIN compound c ON c.id = pc.compound_id "
                "WHERE pc.plant_id = ?",
                (pid,),
            )
        ]

        plants.append({
            "id": pid,
            "accepted_name": row["accepted_name"],
            "family": row["family"],
            "genus": row["genus"],
            "french_name": names["fr"],
            "arabic_name": names["ar"],
            "alt_names": names["alt"],
            "region": row["region"],
            "part_used": row["part_used"],
            "composition_raw": row["composition_raw"],
            "activity_raw": row["activity_raw"],
            "author": row["author"],
            "compounds": compounds,
            "activities": activities,
            "safety_flags": safety,
        })

    conn.close()
    OUT.write_text(
        json.dumps(plants, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    with_act = sum(1 for p in plants if p["activities"])
    print(f"Wrote {len(plants)} plants to {OUT}")
    print(f"  {with_act} with at least one activity")
    print(f"  {sum(len(p['safety_flags']) for p in plants)} safety flags")
    print(f"  {OUT.stat().st_size // 1024} KiB")

    # The offline recommender must score by the same need->activity weights as
    # the server, so the ontology ships with the app rather than being retyped.
    import yaml

    with open(ONTOLOGY_SRC, "r", encoding="utf-8") as f:
        ontology = (yaml.safe_load(f) or {}).get("needs", {})
    ONTOLOGY_OUT.write_text(
        json.dumps(ontology, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Wrote {len(ontology)} needs to {ONTOLOGY_OUT}")

    # ECOCROP ranges, Kc and sowing windows, so the offline agronomy engine
    # computes suitability from stored parameters instead of returning the
    # hardcoded 92% it used to.
    with open(CROPS_SRC, "r", encoding="utf-8") as f:
        crops = yaml.safe_load(f) or {}
    CROPS_OUT.write_text(
        json.dumps(crops, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Wrote {len(crops.get('crops', {}))} crop profiles to {CROPS_OUT}")

    # The same diagnostic rules the server matches on, so an offline diagnosis
    # is the same answer rather than a parallel set with invented confidences.
    import sys

    sys.path.insert(0, str(ROOT / "services" / "api"))
    from app.services.diagnose_service import DIAGNOSTIC_RULES  # noqa: E402

    DIAGNOSTIC_OUT.write_text(
        json.dumps(DIAGNOSTIC_RULES, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(f"Wrote {len(DIAGNOSTIC_RULES)} diagnostic rules to {DIAGNOSTIC_OUT}")


if __name__ == "__main__":
    main()
