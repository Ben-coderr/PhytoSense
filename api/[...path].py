"""
Vercel entrypoint for the PhytoSense API.

The API lives in services/api and is a normal FastAPI application; this file
only makes it importable from the repository root, which is where Vercel runs
the function from. Everything else -- routes, providers, the catalogue -- is
unchanged, so the same code serves local uvicorn, the Docker image and this.

Why the app can run serverless at all: the catalogue is opened read-only
(`mode=ro` in services/api/app/db/repository.py) and ships inside the bundle,
so there is no database to connect to and no writable state to lose between
invocations.

The one thing that does not survive: ProviderRouter keeps per-provider health
(ewma_ok, ewma_ms) in memory. A cold instance starts fresh, so that learned
weighting resets. Failover itself is a static chain and is unaffected.
"""

import sys
from pathlib import Path

# services/api is the import root: the application's modules are written as
# `from app...`, exactly as uvicorn and the Dockerfile's PYTHONPATH expect.
_ROOT = Path(__file__).resolve().parents[1]
_API = _ROOT / "services" / "api"
if str(_API) not in sys.path:
    sys.path.insert(0, str(_API))

from app.main import app as _app  # noqa: E402

# This file is a catch-all ([...path].py), so Vercel routes every /api/* path
# here rather than the single /api/index an index.py would answer. That was
# the first attempt and it failed: the function deployed and served its root
# fine, but /api/index/v1/health 404'd at Vercel's router, before the function
# ever ran.
#
# The request therefore arrives with /api still on the front, and FastAPI's
# routes are mounted at /v1. Strip the prefix so both agree. The index forms
# are kept because reports differ on what a rewrite destination does to the
# path, and a wrong guess 404s every route in production and nowhere else.
_PREFIXES = ("/api/index.py", "/api/index", "/api")


class _StripFunctionPrefix:
    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope.get("type") in ("http", "websocket"):
            path = scope.get("path", "")
            for prefix in _PREFIXES:
                if path == prefix or path.startswith(prefix + "/"):
                    stripped = path[len(prefix):] or "/"
                    scope = {**scope, "path": stripped, "raw_path": stripped.encode()}
                    break
        await self.inner(scope, receive, send)


app = _StripFunctionPrefix(_app)

__all__ = ["app"]
