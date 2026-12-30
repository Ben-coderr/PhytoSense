#!/usr/bin/env python3
"""
Check which external services this deployment can actually reach.

Run after putting keys in .env:

    python3 scripts/check_api_keys.py

It makes one real request per configured service and reports what came back.
For Gemini it also lists the model IDs your key can use, because Google's IDs
change often and a wrong one fails every call -- which otherwise looks like the
model simply answering, since the router falls through to the deterministic
rulebase.

Nothing here is required for the app to run. Without keys, photo
identification and AI research report that they are unconfigured; search, the
recommender, agronomy and diagnosis all work from local data.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "services" / "api"))

try:
    from dotenv import load_dotenv

    load_dotenv(ROOT / ".env")
except ImportError:
    pass

from app.providers.registry import is_valid_key  # noqa: E402

OK, FAIL, SKIP = "  OK  ", " FAIL ", " SKIP "


def report(label: str, status: str, detail: str = "") -> None:
    print(f"[{status}] {label:<22} {detail}")


def check_gemini() -> None:
    key = os.getenv("GEMINI_API_KEY")
    configured = os.getenv("GEMINI_MODEL")

    if not is_valid_key(key):
        report("Gemini", SKIP, "no key set (AI research and prediction stay unavailable)")
        return

    from app.providers.llm.gemini import DEFAULT_MODEL, GeminiLLMProvider

    provider = GeminiLLMProvider()
    models = provider.list_available_models()
    if not models:
        report("Gemini", FAIL, "key set, but the model list could not be retrieved")
        return

    wanted = configured or DEFAULT_MODEL
    if wanted in models:
        report("Gemini", OK, f"model '{wanted}' is available")
    else:
        report("Gemini", FAIL, f"model '{wanted}' is NOT available to this key")
        print(f"         Set GEMINI_MODEL in .env to one of:")
        for m in models[:10]:
            print(f"           {m}")


def check_plantnet() -> None:
    key = os.getenv("PLANTNET_API_KEY")
    if not is_valid_key(key):
        report("Pl@ntNet", SKIP, "no key set (photo identification stays unavailable)")
        return

    import httpx

    try:
        # A request with no image: a valid key gives 400 (bad request),
        # an invalid one gives 401/403.
        resp = httpx.post(
            "https://my-api.plantnet.org/v2/identify/all",
            params={"api-key": key},
            timeout=15.0,
        )
        if resp.status_code in (401, 403):
            report("Pl@ntNet", FAIL, f"key rejected (HTTP {resp.status_code})")
        else:
            report("Pl@ntNet", OK, f"key accepted (HTTP {resp.status_code} for an empty request)")
    except Exception as e:
        report("Pl@ntNet", FAIL, f"could not reach the service: {e}")


def check_groq() -> None:
    key = os.getenv("GROQ_API_KEY")
    if not is_valid_key(key):
        report("Groq", SKIP, "no key set")
        return

    import httpx

    try:
        resp = httpx.get(
            "https://api.groq.com/openai/v1/models",
            headers={"Authorization": f"Bearer {key}"},
            timeout=20.0,
        )
        if resp.status_code == 200:
            ids = sorted(m["id"] for m in resp.json().get("data", []))
            wanted = os.getenv("GROQ_MODEL", "openai/gpt-oss-120b")
            if wanted in ids:
                report("Groq", OK, f"model '{wanted}' is available")
            else:
                report("Groq", FAIL, f"model '{wanted}' is NOT available to this key")
                print("         Set GROQ_MODEL in .env to one of:")
                for m in ids[:10]:
                    print(f"           {m}")
        elif resp.status_code in (401,):
            report("Groq", FAIL, "key rejected (HTTP 401)")
        elif resp.status_code == 403:
            # Groq answers 403 for a blocked network even with no key at all,
            # so this says nothing about whether the key is valid.
            report("Groq", FAIL,
                   "HTTP 403 — Groq is refusing this network, not the key. "
                   "Groq restricts some regions; the key may work elsewhere.")
        else:
            report("Groq", FAIL, f"HTTP {resp.status_code}: {resp.text[:120]}")
    except Exception as e:
        report("Groq", FAIL, f"could not reach the service: {e}")


def check_open_meteo() -> None:
    """No key needed, but the agronomy features are useless without it."""
    import httpx

    try:
        resp = httpx.get(
            "https://api.open-meteo.com/v1/forecast",
            params={
                "latitude": 36.75,
                "longitude": 3.06,
                "daily": "et0_fao_evapotranspiration",
                "forecast_days": 1,
            },
            timeout=15.0,
        )
        if resp.status_code == 200:
            report("Open-Meteo", OK, "reachable (no key required)")
        else:
            report("Open-Meteo", FAIL, f"HTTP {resp.status_code}")
    except Exception as e:
        report("Open-Meteo", FAIL, f"could not reach the service: {e}")


def main() -> None:
    print("Checking external services\n")
    check_open_meteo()
    check_plantnet()
    check_gemini()
    check_groq()
    print(
        "\nSKIP means the feature reports itself unavailable in the app, "
        "which is the intended behaviour without a key."
    )


if __name__ == "__main__":
    main()
