import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Both loopback URLs are used by the launcher and the in-app browser.
  allowedDevOrigins: ['127.0.0.1', 'localhost'],
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "globals.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
