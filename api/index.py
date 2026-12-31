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

# Vercel's routing is inconsistent about what path a rewritten request carries
# by the time it reaches the function: reports exist both of the original path
# surviving (/v1/health) and of the rewrite destination replacing it
# (/api/index/v1/health). Guessing wrong means every route 404s in production
# and nowhere else, so this normalises whichever arrives instead of betting on
# one. It is a no-op when the path is already correct.
_PREFIXES = ("/api/index.py", "/api/index")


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
