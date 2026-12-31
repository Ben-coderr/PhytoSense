import type { NextConfig } from "next";

// Where /v1/* should go, in the three situations this app actually runs in.
//
//  1. API_URL set            -- an API hosted somewhere else (Render, or a
//                               local uvicorn on a non-default port).
//  2. on Vercel, unset       -- the Python catch-all deployed alongside this
//                               app from api/[...path].py. Same origin, so
//                               there is nothing to configure and nothing to
//                               drift. The path travels in `__p` because
//                               Vercel routes only a single segment to a
//                               function: /api/v1/health never arrives, so
//                               the function reassembles it. See api/router.py.
//  3. local dev, unset       -- the uvicorn you run with ./dev.sh.
//
// The old default was 127.0.0.1:8000 in every case, which on Vercel means
// Vercel's own machine: the site would build, load, and fail on every click.
const apiBase = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL;
const onVercel = Boolean(process.env.VERCEL);

const destination = apiBase
  ? `${apiBase}/v1/:path*`
  : onVercel
    ? "/api/router?__p=/v1/:path*"
    : "http://127.0.0.1:8000/v1/:path*";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      // The API serves /v1 only. The /api/* mirror it used to carry was
      // removed, so forwarding that prefix just produced 404s that looked
      // like empty results.
      { source: "/v1/:path*", destination },
    ];
  },
};

export default nextConfig;
