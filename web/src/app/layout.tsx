import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "PowPred – ski conditions and 7-day ski scores",
  description:
    "Compare Park City, Vail, Northstar, Heavenly and Mammoth: current snow, open terrain and a daily ski score from mountain forecasts.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="container">
            <Link href="/" className="brand">
              PowPred<span>ski conditions</span>
            </Link>
          </div>
        </header>
        <main>
          <div className="container">{children}</div>
        </main>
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
