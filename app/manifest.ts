import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DBS Marketing Hub",
    short_name: "Marketing Hub",
    description: "SEO, paid media, social and client reporting — automated.",
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#0a1030",
    theme_color: "#1746ff",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    shortcuts: [
      { name: "Approvals", url: "/inbox" },
      { name: "Alerts", url: "/dashboard?tab=alerts" },
      { name: "Tasks", url: "/tasks" },
    ],
  };
}
