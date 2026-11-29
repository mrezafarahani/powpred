import type { MetadataRoute } from "next";

// Lets phones install PowPred to the home screen as a full-screen app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "PowPred – where to ski this week",
    short_name: "PowPred",
    description: "7-day ski scores, snow, open terrain and webcams for North American resorts.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#0d1d31",
    theme_color: "#0d1d31",
    categories: ["sports", "weather", "travel"],
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
