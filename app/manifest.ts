import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "DBS Marketing Hub",
    short_name: "Marketing Hub",
    description: "SEO, paid media, social and client reporting — automated.",
    start_url: "/",
    display: "standalone",
    background_color: "#0b0d19",
    theme_color: "#0050ff",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
