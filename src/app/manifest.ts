import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Horaires",
    short_name: "Horaires",
    start_url: "/app",
    display: "standalone",
    background_color: "#f6f5f2",
    theme_color: "#0f5e57",
    lang: "fr-CA",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
