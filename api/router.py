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

                        How a request gets here
                        -----------------------
Vercel only routes a *single* path segment to a Python function. Both earlier
attempts died on that, in production and nowhere else:

  - api/index.py      answered /api/index and nothing beneath it, so
                      /api/index/v1/health 404'd at Vercel's router.
  - api/[...path].py  behaved the same: /api/health reached it, /api/v1/health
                      did not. The catch-all matched one segment, not many.

So the path is not carried in the URL at all. next.config.ts rewrites
/v1/:path* to this function with the original path in the `__p` query
parameter, and the middleware below puts it back before FastAPI sees the
request. One segment, no reliance on how Vercel treats a rewrite destination.
"""

import sys
from pathlib import Path
from urllib.parse import parse_qs, urlencode

# services/api is the import root: the application's modules are written as
# `from app...`, exactly as uvicorn and the Dockerfile's PYTHONPATH expect.
_ROOT = Path(__file__).resolve().parents[1]
_API = _ROOT / "services" / "api"
if str(_API) not in sys.path:
    sys.path.insert(0, str(_API))

from app.main import app as _app  # noqa: E402

# Kept as a safety net: if a deployment ever does route the original path here
# intact, these prefixes are stripped so the request still lands correctly.
_PREFIXES = ("/api/router", "/api/index.py", "/api/index", "/api")


class _RestorePath:
    """Rebuild the real request path before FastAPI routes it."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope.get("type") in ("http", "websocket"):
            path = scope.get("path", "")
            raw_qs = scope.get("query_string", b"") or b""
            params = parse_qs(raw_qs.decode("latin-1"), keep_blank_values=True)

            carried = params.pop("__p", [None])[0]
            if carried:
                # The rewrite carried the original path; `__p` is ours, so it
                # is removed rather than passed on to the application.
                path = carried if carried.startswith("/") else "/" + carried
                raw_qs = urlencode(params, doseq=True).encode("latin-1")
            else:
                for prefix in _PREFIXES:
                    if path == prefix or path.startswith(prefix + "/"):
                        path = path[len(prefix):] or "/"
                        break

            scope = {
                **scope,
                "path": path,
                "raw_path": path.encode(),
                "query_string": raw_qs,
            }
        await self.inner(scope, receive, send)


app = _RestorePath(_app)

__all__ = ["app"]
