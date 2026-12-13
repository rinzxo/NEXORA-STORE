import type { NextConfig } from "next";

const isDevelopmentServer = process.env.NODE_ENV === "development";

const nextConfig: NextConfig = {
  distDir: isDevelopmentServer ? ".next" : ".next-build",
  output: 'export',
  trailingSlash: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
