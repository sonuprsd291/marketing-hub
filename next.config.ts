import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Internal dashboard: every page is per-request (auth + live DB data),
  // so we use the classic dynamic rendering model.
  serverExternalPackages: ["pg", "nodemailer"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
