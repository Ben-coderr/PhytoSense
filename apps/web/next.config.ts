import type { NextConfig } from "next";

const apiBase = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      // The API serves /v1 only. The /api/* mirror it used to carry was
      // removed, so forwarding that prefix just produced 404s that looked
      // like empty results.
      {
        source: "/v1/:path*",
        destination: `${apiBase}/v1/:path*`,
      },
    ];
  },
};

export default nextConfig;
