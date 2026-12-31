#!/usr/bin/env python3
"""Check the mobile app's translations against the keys it actually calls.

Three failures this catches, each of which shipped at least once:

  missing key     i18next silently renders the English defaultValue, so the
                  screen looks finished and simply never translates. 30 keys
                  were missing and nothing anywhere said so.

  single braces   i18next interpolates {{var}}. A {var} is printed verbatim;
                  "{query}" appeared on screen in a published build.

  duplicate text  the same string under several keys usually means an edit
                  matched by leaf name and overwrote its namesakes. That put
                  the scan screen's subtitle on the Care Advisor screen.

Run: python3 scripts/check_i18n.py
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
LANGS = ("en", "fr", "ar")
SINGLE_BRACE = re.compile(r"(?<!\{)\{([a-zA-Z_][a-zA-Z0-9_]*)\}(?!\})")


def called_keys() -> set[str]:
    keys: set[str] = set()
    for base in ("apps/mobile/app", "apps/mobile/src"):
        for f in (ROOT / base).rglob("*.tsx"):
            keys |= set(re.findall(r"\bt\(\s*'([^']+)'", f.read_text()))
    return keys


def flatten(node, prefix="") -> dict[str, str]:
    out: dict[str, str] = {}
    for k, v in node.items():
        key = f"{prefix}{k}"
        if isinstance(v, dict):
            out.update(flatten(v, key + "."))
        else:
            out[key] = v
    return out


def main() -> int:
    keys = called_keys()
    failures: list[str] = []

    for lang in LANGS:
        path = ROOT / "packages" / "i18n" / f"{lang}.json"
        table = flatten(json.loads(path.read_text()))

        missing = sorted(k for k in keys if k not in table)
        if missing:
            failures.append(
                f"{lang}: {len(missing)} key(s) the app calls are absent, so they "
                f"render in English: {', '.join(missing[:6])}"
                + (" ..." if len(missing) > 6 else "")
            )

        raw = path.read_text()
        bad = SINGLE_BRACE.findall(raw)
        if bad:
            failures.append(
                f"{lang}: {len(bad)} single-brace placeholder(s) print verbatim; "
                f"i18next needs {{{{var}}}}: {sorted(set(bad))}"
            )

        # A long string repeated under unrelated keys is the signature of an
        # edit that matched by leaf name. Short labels legitimately repeat.
        seen: dict[str, list[str]] = {}
        for k, v in table.items():
            if isinstance(v, str) and len(v) > 40:
                seen.setdefault(v, []).append(k)
        for text, where in seen.items():
            roots = {k.rsplit(".", 1)[0] for k in where}
            if len(where) > 1 and len(roots) > 1:
                failures.append(
                    f"{lang}: one string under {len(where)} unrelated keys "
                    f"({', '.join(sorted(where)[:4])}): {text[:60]}..."
                )

    print(f"keys called by the app: {len(keys)}")
    for lang in LANGS:
        table = flatten(json.loads((ROOT / "packages" / "i18n" / f"{lang}.json").read_text()))
        print(f"  {lang}: {sum(1 for k in keys if k in table)}/{len(keys)}")

    if failures:
        print("\nFAILED")
        for f in failures:
            print(f"  - {f}")
        return 1
    print("\nAll three languages complete, no verbatim placeholders, no duplicated strings.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
