#!/usr/bin/env python3
"""
🌿 PhytoSense v2 — Master End-to-End System Verification Suite
Validates the complete native stack:
1. SQLite Database & FTS5 Full-Text Search Integrity
2. FastAPI Backend Router Endpoints (Health, Catalog, Recommender, Agronomy, Pathology)
3. Safety & Clinical Contraindication Enforcement
4. Next.js Web Application HTTP Availability
5. Expo Mobile TypeScript Type Safety
6. Client contracts: the exact payloads the web and mobile apps send
7. Honesty: adversarial inputs must decline, not invent
8. The real UI, clicked in a browser

Checks 6 to 8 exist because an earlier version of this script reported
"16/16 ALL CHECKS PASSED" while three of the four dashboard tabs were dead.
Every check it ran called the API with a payload written in this file,
correctly, so it proved the API worked and said nothing about whether any
client called it correctly, or whether any page did anything when clicked.
"""

import sys
import os
import sqlite3
import json
from urllib.parse import quote
import urllib.request
import urllib.error
import re
import shutil
import time
import subprocess
from pathlib import Path

# Paths
ROOT_DIR = Path(__file__).resolve().parent.parent
SQLITE_DB = ROOT_DIR / "data" / "curated" / "plants_v2.sqlite"
API_BASE = "http://localhost:8000"
WEB_BASE = "http://localhost:3001"
MOBILE_DIR = ROOT_DIR / "apps" / "mobile"

# Terminal Colors
GREEN = "\033[92m"
BLUE = "\033[94m"
YELLOW = "\033[93m"
RED = "\033[91m"
BOLD = "\033[1m"
RESET = "\033[0m"

checks_passed = 0
checks_total = 0

def check(title: str, condition: bool, details: str = ""):
    global checks_passed, checks_total
    checks_total += 1
    if condition:
        checks_passed += 1
        print(f"  {GREEN}✓ PASS{RESET} {BOLD}{title}{RESET}" + (f" ({details})" if details else ""))
    else:
        print(f"  {RED}✗ FAIL{RESET} {BOLD}{title}{RESET}" + (f" - {details}" if details else ""))

def http_get(url: str, timeout: float = 6.0):
    req = urllib.request.Request(url, headers={"User-Agent": "PhytoSense-Verifier/2.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        # An error status can be the correct answer -- a 503 saying a feature
        # needs an API key is something this suite checks for -- so return it.
        return e.code, e.read().decode("utf-8")

def http_post(url: str, data: dict, timeout: float = 8.0):
    body = json.dumps(data).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={"Content-Type": "application/json", "User-Agent": "PhytoSense-Verifier/2.0"}
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8")

def verify_sqlite():
    print(f"\n{BLUE}{BOLD}[1/7] SQLite & FTS5 Data Layer Verification{RESET}")
    if not SQLITE_DB.exists():
        check("SQLite Database File Exists", False, f"File missing at {SQLITE_DB}")
        return

    check("SQLite Database File Exists", True, str(SQLITE_DB.relative_to(ROOT_DIR)))
    
    conn = sqlite3.connect(SQLITE_DB)
    cursor = conn.cursor()

    # Table counts
    cursor.execute("SELECT COUNT(*) FROM plant")
    plant_count = cursor.fetchone()[0]
    check("Plant Taxa Count (>= 150)", plant_count >= 150, f"{plant_count} curated taxa")

    cursor.execute("SELECT COUNT(*) FROM plant_name")
    name_count = cursor.fetchone()[0]
    check("Multilingual Names Count (>= 400)", name_count >= 400, f"{name_count} vernacular names")

    cursor.execute("SELECT COUNT(*) FROM compound")
    compound_count = cursor.fetchone()[0]
    check("Chemical Compounds Count (>= 10)", compound_count >= 10, f"{compound_count} compounds")

    cursor.execute("SELECT COUNT(*) FROM safety_flag")
    safety_count = cursor.fetchone()[0]
    check("Safety Flags Count (>= 25)", safety_count >= 25, f"{safety_count} safety flags")

    # FTS5 search
    cursor.execute("SELECT count(*) FROM plant_fts WHERE plant_fts MATCH 'zaatar'")
    fts_zaatar = cursor.fetchone()[0]
    check("FTS5 Full-Text Search ('zaatar')", fts_zaatar > 0, f"Found {fts_zaatar} matches")

    conn.close()

def verify_api():
    print(f"\n{BLUE}{BOLD}[2/7] FastAPI Native Backend Routers Verification ({API_BASE}){RESET}")

    # 1. Health
    try:
        status, body = http_get(f"{API_BASE}/health")
        data = json.loads(body)
        check("GET /health", status == 200 and data.get("status") == "healthy", f"HTTP {status}")
    except Exception as e:
        check("GET /health", False, f"Connection failed: {e}")
        print(f"    {YELLOW}Hint: Start the native stack with `./dev.sh --web` or `./dev.sh --all`{RESET}")
        return

    # 2. Plant Catalog
    try:
        status, body = http_get(f"{API_BASE}/v1/plants?limit=5")
        data = json.loads(body)
        count = len(data.get("items", []))
        check("GET /v1/plants", status == 200 and count > 0, f"Returned {count} items")
    except Exception as e:
        check("GET /v1/plants", False, str(e))

    # 3. Plant Search
    try:
        status, body = http_get(f"{API_BASE}/v1/plants/search?q=thymus")
        data = json.loads(body)
        results = data.get("results", [])
        check("GET /v1/plants/search?q=thymus", status == 200 and len(results) > 0, f"Found {len(results)} results")
    except Exception as e:
        check("GET /v1/plants/search", False, str(e))

    # 4. Clinical Recommender & Safety Filter
    try:
        post_data = {
            "needs": ["skin.acne"],
            "profile": {
                "pregnant": True,
                "pediatric": False,
                "allergy_families": ["Asteraceae"]
            },
            "limit": 5
        }
        status, body = http_post(f"{API_BASE}/v1/recommend", post_data)
        data = json.loads(body)
        recs = data.get("results", [])
        excluded = data.get("excluded_for_safety", 0)
        # Verify no Asteraceae or contra-indicated plants are recommended
        asteraceae_leaks = [r for r in recs if r.get("family") == "Asteraceae"]
        check(
            "POST /v1/recommend (Safety Filtering)",
            status == 200 and len(recs) > 0 and len(asteraceae_leaks) == 0,
            f"{len(recs)} safe matches, {excluded} excluded for pregnancy/allergy"
        )
    except Exception as e:
        check("POST /v1/recommend", False, str(e))

    # 5. Agronomy Suitability
    try:
        suit_data = {
            "lat": 36.75,
            "lon": 3.05,
            "scientific_name": "Thymus vulgaris",
            "soil_ph": 7.3
        }
        status, body = http_post(f"{API_BASE}/v1/cultivation/suitability", suit_data)
        data = json.loads(body)
        score = data.get("suitability_percent")
        check(
            "POST /v1/cultivation/suitability",
            status == 200 and score is not None,
            f"Algiers suitability: {score}%"
        )
    except Exception as e:
        check("POST /v1/cultivation/suitability", False, str(e))

    # 6. Irrigation Schedule
    try:
        status, body = http_get(f"{API_BASE}/v1/cultivation/irrigation?lat=36.75&lon=3.05&scientific_name=Thymus%20vulgaris")
        data = json.loads(body)
        weekly = data.get("weekly_total_litres_m2")
        check(
            "GET /v1/cultivation/irrigation",
            status == 200 and weekly is not None,
            f"Weekly need: {weekly} L/m²"
        )
    except Exception as e:
        check("GET /v1/cultivation/irrigation", False, str(e))

    # 7. Pathology Diagnostics
    try:
        diag_data = {
            "symptoms": ["white_spots", "powdery_coating"],
            "plant_name": "Thymus vulgaris"
        }
        status, body = http_post(f"{API_BASE}/v1/diagnose", diag_data)
        data = json.loads(body)
        count = data.get("diagnoses_count", 0)
        check(
            "POST /v1/diagnose",
            status == 200 and count > 0,
            f"Identified {count} pathologies"
        )
    except Exception as e:
        check("POST /v1/diagnose", False, str(e))

def verify_web():
    print(f"\n{BLUE}{BOLD}[3/7] Next.js Web Application Verification ({WEB_BASE}){RESET}")
    try:
        status, body = http_get(WEB_BASE, timeout=6.0)
        has_content = len(body) > 100
        check("GET / (Web Dashboard)", status == 200 and has_content, f"HTTP {status}, size: {len(body)} bytes")
    except Exception as e:
        check("GET / (Web Dashboard)", False, f"Could not reach {WEB_BASE}: {e}")

def verify_mobile():
    print(f"\n{BLUE}{BOLD}[4/7] Expo Mobile App Typecheck & Assets ({MOBILE_DIR.relative_to(ROOT_DIR)}){RESET}")
    
    # 1. The data the app actually loads.
    #
    # This used to check assets/plants.db and assets/db/plants.sqlite. The app
    # never opens either: openDatabaseAsync('plants.db') creates a fresh
    # database in the app's own directory and seeds it from plants_seed.json.
    # So the check passed on two stale files while saying nothing about the
    # data the app really uses.
    seed = MOBILE_DIR / "src" / "lib" / "db" / "plants_seed.json"
    ontology = MOBILE_DIR / "src" / "lib" / "db" / "need_ontology.json"
    crops = MOBILE_DIR / "src" / "lib" / "db" / "crop_params.json"
    rules = MOBILE_DIR / "src" / "lib" / "db" / "diagnostic_rules.json"
    for path, label in (
        (seed, "Offline catalogue seed"),
        (ontology, "Offline need ontology"),
        (crops, "Offline crop parameters"),
        (rules, "Offline diagnostic rules"),
    ):
        check(
            f"Mobile {label}",
            path.exists() and path.stat().st_size > 0,
            f"{path.stat().st_size // 1024} KB" if path.exists()
            else "missing → run data/pipelines/08_export_mobile_seed.py",
        )

    stale = [
        pth for pth in (MOBILE_DIR / "assets" / "plants.db",
                        MOBILE_DIR / "assets" / "db" / "plants.sqlite")
        if pth.exists()
    ]
    if stale:
        print(f"    {YELLOW}Note: {len(stale)} bundled .db asset(s) are not opened by the app "
              f"and add ~{sum(x.stat().st_size for x in stale) // 1024} KB to the bundle.{RESET}")

    # 2. TypeScript compilation
    try:
        res = subprocess.run(
            ["npx", "tsc", "--noEmit"],
            cwd=MOBILE_DIR,
            capture_output=True,
            text=True,
            timeout=30
        )
        check(
            "Mobile TypeScript Compilation (npx tsc --noEmit)",
            res.returncode == 0,
            "0 errors" if res.returncode == 0 else f"{res.stderr[:200]}"
        )
    except Exception as e:
        check("Mobile TypeScript Compilation", False, str(e))

# ==========================================================================
# Client contracts
# ==========================================================================

def verify_client_contracts():
    """
    Post the exact payloads the web and mobile clients send.

    This is the gap that let three dead dashboard tabs pass a 16/16 run: every
    check above calls the API with a payload written here, correctly, so it
    proves the API works and says nothing about whether any client calls it
    correctly. The dashboard was sending `plant_name`/`latitude`/`longitude`
    where the API wants `scientific_name`/`lat`/`lon`, and swallowing the 422.
    """
    print(f"\n{BLUE}{BOLD}[5/7] Client Contract Verification (payloads as the apps send them){RESET}")

    # --- web dashboard: therapeutic engine ---
    try:
        status, body = http_post(
            f"{API_BASE}/v1/recommend",
            {
                "needs": ["skin.acne"],
                "profile": {"pregnant": False, "child": False, "allergy_families": []},
                "limit": 6,
                "lang": "fr",
            },
        )
        data = json.loads(body)
        ok = status == 200 and len(data.get("results", [])) > 0
        check("Web → POST /v1/recommend", ok, f"HTTP {status}, {len(data.get('results', []))} results")
    except Exception as e:
        check("Web → POST /v1/recommend", False, str(e))

    # --- web dashboard: agronomy, with soil_ph omitted as the UI now omits it ---
    try:
        status, body = http_post(
            f"{API_BASE}/v1/cultivation/suitability",
            {"lat": 36.75, "lon": 3.06, "scientific_name": "Nigella sativa L."},
        )
        data = json.loads(body)
        ok = status == 200 and "suitability_percent" in data
        check("Web → POST /v1/cultivation/suitability", ok, f"HTTP {status}")
        if ok:
            labelled = all("label" in f for f in data.get("factors", {}).values())
            check("  factors carry display labels", labelled,
                  "no raw keys reach the UI" if labelled else "a factor has no label")
    except Exception as e:
        check("Web → POST /v1/cultivation/suitability", False, str(e))

    # --- web dashboard: diagnosis, with symptom ids the API actually knows ---
    try:
        status, body = http_get(f"{API_BASE}/v1/diagnose/symptoms")
        payload = json.loads(body)
        known = {s["id"] for s in (payload.get("symptoms") if isinstance(payload, dict) else payload)}
        status, body = http_post(
            f"{API_BASE}/v1/diagnose",
            {"symptoms": sorted(known)[:2], "plant_name": "Thymus", "language": "en"},
        )
        data = json.loads(body)
        ok = status == 200 and data.get("diagnoses_count", 0) > 0
        check("Web → POST /v1/diagnose", ok, f"HTTP {status}, {data.get('diagnoses_count')} matches")
    except Exception as e:
        check("Web → POST /v1/diagnose", False, str(e))

    # --- the option lists the UI renders must exist ---
    for label, path, key in (
        ("GET /v1/recommend/needs", "/v1/recommend/needs", "needs"),
        ("GET /v1/diagnose/symptoms", "/v1/diagnose/symptoms", "symptoms"),
        ("GET /v1/capabilities", "/v1/capabilities", "catalogue"),
        ("GET /v1/cultivation/crops", "/v1/cultivation/crops", None),
    ):
        try:
            status, body = http_get(f"{API_BASE}{path}")
            data = json.loads(body)
            items = data.get(key) if key else data
            ok = status == 200 and bool(items)
            check(label, ok, f"HTTP {status}")
        except Exception as e:
            check(label, False, str(e))

    # --- mobile: offline seed must match the served catalogue ---
    try:
        seed_path = MOBILE_DIR / "src" / "lib" / "db" / "plants_seed.json"
        seed = json.loads(seed_path.read_text(encoding="utf-8"))
        status, body = http_get(f"{API_BASE}/v1/capabilities")
        served = json.loads(body)["catalogue"]["plant_count"]
        check(
            "Mobile offline seed matches the catalogue",
            len(seed) == served,
            f"{len(seed)} bundled vs {served} served"
            + ("" if len(seed) == served else "  → run data/pipelines/08_export_mobile_seed.py"),
        )
    except Exception as e:
        check("Mobile offline seed matches the catalogue", False, str(e))


# ==========================================================================
# Honesty: the app must decline rather than invent
# ==========================================================================

def verify_honesty():
    """
    Adversarial inputs. Each must produce an honest "no result" or an explicit
    "unavailable", never confident filler.
    """
    print(f"\n{BLUE}{BOLD}[6/7] Honesty Verification (adversarial inputs){RESET}")

    # Nonsense and common words must not match plants.
    for term in ("xyzzy", "table", "de la plante", "qqqqqq", "Plastic chair"):
        try:
            status, body = http_get(f"{API_BASE}/v1/plants/search?q={quote(term)}")
            results = json.loads(body).get("results", [])
            check(f'search "{term}" returns nothing', status == 200 and len(results) == 0,
                  "0 results" if not results else f"{len(results)} results: {results[0].get('scientific_name')}")
        except Exception as e:
            check(f'search "{term}"', False, str(e))

    # Real names must still be found, including a misspelling.
    for term, expect in (("thymus", "thym"), ("Nigela sativa", "nigella"), ("romarin", "rosmarinus")):
        try:
            status, body = http_get(f"{API_BASE}/v1/plants/search?q={quote(term)}")
            results = json.loads(body).get("results", [])
            hit = any(expect in (r.get("scientific_name", "") + r.get("french_name", "") or "").lower()
                      for r in results)
            check(f'search "{term}" still finds it', hit, f"{len(results)} results")
        except Exception as e:
            check(f'search "{term}"', False, str(e))

    # Research has no deterministic answer: without a key it must refuse.
    try:
        status, body = http_post(f"{API_BASE}/v1/research", {"scientific_name": "Plastic chair"})
        data = json.loads(body)
        caps = json.loads(http_get(f"{API_BASE}/v1/capabilities")[1])
        if caps["deep_research"]["available"]:
            check("research declines unknown input", True, "AI provider configured; skipped")
        else:
            detail = data.get("detail", {})
            ok = status == 503 and isinstance(detail, dict) and detail.get("requires_api_key")
            check("research refuses without an AI key", ok, f"HTTP {status}")
    except Exception as e:
        check("research refuses without an AI key", False, str(e))

    # Prediction must declare a gap rather than fill it.
    try:
        status, body = http_get(f"{API_BASE}/v1/plants/44/predict")
        data = json.loads(body)
        consistent = bool(data.get("based_on_compounds")) == bool(data.get("sufficient_data"))
        check("prediction only claims what it can support", status == 200 and consistent,
              f"sufficient_data={data.get('sufficient_data')}, compounds={len(data.get('based_on_compounds') or [])}")
    except Exception as e:
        check("prediction only claims what it can support", False, str(e))

    # Every therapeutic surface carries a disclaimer.
    try:
        missing = []
        for path, payload in (
            ("/v1/recommend", {"needs": ["skin.acne"], "limit": 1}),
            ("/v1/diagnose", {"symptoms": ["white_spots"]}),
        ):
            data = json.loads(http_post(f"{API_BASE}{path}", payload)[1])
            if not (data.get("disclaimer") or "").strip():
                missing.append(path)
        if not json.loads(http_get(f"{API_BASE}/v1/plants/1")[1]).get("disclaimer"):
            missing.append("/v1/plants/{id}")
        check("therapeutic surfaces carry a disclaimer", not missing,
              "recommend, monograph, diagnose" if not missing else f"missing on {missing}")
    except Exception as e:
        check("therapeutic surfaces carry a disclaimer", False, str(e))


# ==========================================================================
# The real UI
# ==========================================================================

def verify_ui():
    """
    Drive the actual pages. Every check before this one talks to the API or
    reads a file; none of them clicks anything, which is exactly how three
    dead dashboard tabs passed verification.

    Uses the agent-browser CLI when it is installed, and skips otherwise
    rather than reporting a pass it did not earn.
    """
    print(f"\n{BLUE}{BOLD}[7/7] Real UI Verification (clicks the pages){RESET}")

    if not shutil.which("agent-browser"):
        print(f"    {YELLOW}SKIPPED: agent-browser not installed "
              f"(npm i -g agent-browser && agent-browser install){RESET}")
        print(f"    {YELLOW}The UI is NOT verified by this run.{RESET}")
        return

    session = "phytosense-verify"

    def ab(*args: str, timeout: int = 90) -> str:
        res = subprocess.run(
            ["agent-browser", *args, "--session", session],
            capture_output=True, text=True, timeout=timeout,
        )
        return res.stdout + res.stderr

    def ref_for(pattern: str, exact: bool = False) -> str:
        """The ref of the first interactive element matching `pattern`.

        Snapshot lines look like: `- button "Therapeutic matching" [ref=e83]`.

        With `exact`, the quoted label must equal `pattern`. Needed because a
        substring match on "Search" finds the "Search & identify" tab before
        the Search button, and clicking the tab looks exactly like a search
        that returned nothing.
        """
        for line in ab("snapshot", "-i", timeout=120).splitlines():
            if exact:
                label = re.search(r'"([^"]*)"', line)
                if not label or label.group(1).strip().lower() != pattern.lower():
                    continue
            elif pattern.lower() not in line.lower():
                continue
            match = re.search(r"\[ref=(e\d+)\]", line)
            if match:
                return match.group(1)
        return ""

    try:
        for page, label in (("/dashboard", "Dashboard"), ("/demo", "Live demo")):
            ab("open", f"{WEB_BASE}{page}", timeout=120)
            time.sleep(6)
            snapshot = ab("snapshot", "-c", timeout=120)
            check(f"{label} renders", len(snapshot) > 200, f"{len(snapshot)} bytes of accessibility tree")

            console = ab("console", timeout=60)
            errors = [
                ln for ln in console.splitlines()
                if "[error]" in ln.lower() and "devtools" not in ln.lower()
            ]
            check(f"{label} has no console errors", not errors,
                  "clean" if not errors else errors[0][:120])

        # The catalogue tab's search, driven through the browser. This one is
        # here because it broke and nothing caught it: the page still called
        # the /api/* mirror after the API was consolidated onto /v1, so every
        # search 404'd and reported "No plants found" for species that are
        # plainly in the catalogue. Calling the API directly would not have
        # found it -- only going through the page's own fetch does.
        ab("open", f"{WEB_BASE}/dashboard", timeout=120)
        time.sleep(6)
        ab("type", "input", "Thymus", timeout=60)
        time.sleep(1)
        search_ref = ref_for("Search", exact=True)
        if not search_ref:
            check("Dashboard catalogue search runs", False, "no Search button found")
        else:
            ab("click", f"@{search_ref}", timeout=60)
            time.sleep(5)
            body = ab("snapshot", timeout=120)
            low = body.lower()
            found = "ciliatus" in low or "pallidus" in low
            empty = "no plants found" in low or "aucune plante" in low
            check(
                "Dashboard catalogue search returns the species",
                found and not empty,
                "Thymus found" if found and not empty
                else "search returned nothing for a species that is in the catalogue",
            )

        # Each dashboard tab must actually produce something. A tab that
        # renders its form and then does nothing when clicked is what passed
        # the old 16/16 run three times over.
        for tab_text, select_text, action_text, expect in (
            # The Generate/Run buttons stay disabled until something is
            # selected, so each tab is driven the way a user drives it.
            ("Therapeutic matching", "Acne", "Generate", "%"),
            ("Agronomy & climate", "", "Calculate", "adaptation"),
            ("Plant health", "White powdery coating", "Run Diagnosis", "%"),
        ):
            # Reload before each tab so the tabs are tested independently and
            # a long result list from the previous one cannot crowd out the
            # controls this one needs.
            ab("open", f"{WEB_BASE}/dashboard", timeout=120)
            time.sleep(6)

            tab_ref = ref_for(tab_text)
            if not tab_ref:
                check(f"Dashboard tab '{tab_text}' is reachable", False, "tab button not found")
                continue
            ab("click", f"@{tab_ref}", timeout=60)
            time.sleep(2)

            if select_text:
                select_ref = ref_for(select_text)
                if not select_ref:
                    check(f"Dashboard tab '{tab_text}' offers options", False,
                          f"no '{select_text}' to select")
                    continue
                ab("click", f"@{select_ref}", timeout=60)
                time.sleep(1)

            action_ref = ref_for(action_text)
            if not action_ref:
                check(f"Dashboard tab '{tab_text}' responds", False,
                      f"no '{action_text}…' control found")
                continue
            ab("click", f"@{action_ref}", timeout=60)
            time.sleep(10)

            body = ab("snapshot", timeout=120)
            produced = expect.lower() in body.lower()
            errored = "error-banner" in body.lower() or "echec" in body.lower()
            check(
                f"Dashboard tab '{tab_text}' produces a result",
                produced and not errored,
                "result rendered" if produced and not errored
                else ("an error was shown" if errored else f"no '{expect}' in the output"),
            )
    except Exception as e:
        check("Real UI verification", False, str(e))
    finally:
        subprocess.run(["agent-browser", "close", "--session", session],
                       capture_output=True, timeout=60)

def main():
    print(f"{BOLD}🌿 PhytoSense v2 Master Verification Suite{RESET}")
    print(f"Platform: Native macOS (Zero Docker) | Architecture: Monorepo v2\n{'=' * 65}")

    verify_sqlite()
    verify_api()
    verify_web()
    verify_mobile()
    verify_client_contracts()
    verify_honesty()
    verify_ui()

    print(f"\n{'=' * 65}")
    success_rate = (checks_passed / checks_total) * 100 if checks_total > 0 else 0
    if checks_passed == checks_total:
        print(f"{GREEN}{BOLD}✓ ALL {checks_total} CHECKS PASSED ({success_rate:.0f}%){RESET}")
        print("Note: a pass means these checks pass, not that the system is complete.")
        print("Features needing an API key report themselves unavailable; see "
              "`python3 scripts/check_api_keys.py`.")
        sys.exit(0)
    else:
        print(f"{YELLOW}{BOLD}⚠️ {checks_passed}/{checks_total} CHECKS PASSED ({success_rate:.0f}%){RESET}")
        sys.exit(1)

if __name__ == "__main__":
    main()
