// Wat dit doet: de instellingen van de MANET-app. MANET draait op zijn eigen localhost (poort 3001, zie package.json).
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: { position: "bottom-right" },
};

export default nextConfig;
