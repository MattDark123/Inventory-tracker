import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Bulk actions can carry a few thousand device ids in a server action payload.
    serverActions: { bodySizeLimit: "4mb" },
  },
};

export default nextConfig;
