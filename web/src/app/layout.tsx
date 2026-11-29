import type { Metadata, Viewport } from "next";
import { SITE_URL } from "@/lib/site";
import { ClerkProvider } from "@clerk/nextjs";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "PowPred – ski conditions and 7-day ski scores", template: "%s | PowPred" },
  description:
    "Where to ski this week: current snow, open terrain, live webcams and a daily ski score from mountain forecasts for 389 North American resorts.",
  applicationName: "PowPred",
  appleWebApp: { capable: true, title: "PowPred", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
  openGraph: { siteName: "PowPred", type: "website" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#0d1d31",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <ClerkProvider>{children}</ClerkProvider>
        <Analytics />
        <SpeedInsights />
        <footer>
          <div className="container">
            Conditions from resort reports (Mammoth feed, OnTheSnow) and USDA SNOTEL. Forecasts from Open-Meteo
            (ECMWF, GFS, ICON) and the National Weather Service, at each resort&apos;s base, mid and summit
            elevation.
          </div>
        </footer>
      </body>
    </html>
  );
}
