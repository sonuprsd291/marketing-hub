import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Internal dashboard: every page is per-request (auth + live DB data),
  // so we use the classic dynamic rendering model.
  experimental: {
    serverActions: { bodySizeLimit: "10mb" },
    // Reopening a page you saw in the last 30 s (back button, switching tabs) shows it instantly from memory.
    // Any change you make through the app clears this, so you never see your own edits out of date.
    staleTimes: { dynamic: 30, static: 180 },
  },
  serverExternalPackages: ["pg", "nodemailer"],
  compress: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'" },
        ],
      },
    ];
  },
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
