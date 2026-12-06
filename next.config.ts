import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const nextConfig: NextConfig = {
  allowedDevOrigins: [
    "127.0.0.1",
    new URL(process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000")
      .hostname,
  ],
  /* config options here */
  experimental: {
    agentFeedback: true,
    // Browser-local navigation cache; never share authenticated RPC data.
    staleTimes: { dynamic: 120, static: 120 },
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

const withNextIntl = createNextIntlPlugin();
export default withNextIntl(nextConfig);
