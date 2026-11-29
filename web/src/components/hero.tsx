import Link from "next/link";
import type { Units } from "@/lib/format";
import { UnitToggle } from "./ui";
import { Account } from "./account";

/** Layered mountain ridges along the bottom of the hero. */
function Ridges() {
  return (
    <svg className="ridges" viewBox="0 0 1440 220" preserveAspectRatio="none" aria-hidden="true">
      <path
        className="ridge ridge-far"
        d="M0 150 L120 92 L210 128 L330 52 L430 110 L540 70 L640 120 L760 40 L880 108 L980 76 L1090 130 L1210 64 L1330 112 L1440 84 V220 H0 Z"
      />
      <path
        className="ridge ridge-mid"
        d="M0 180 L90 140 L200 170 L300 118 L420 166 L520 132 L650 176 L780 120 L900 168 L1010 136 L1130 178 L1250 130 L1360 170 L1440 150 V220 H0 Z"
      />
      <path className="ridge ridge-near" d="M0 204 L160 176 L320 200 L520 172 L720 204 L940 178 L1160 202 L1320 184 L1440 198 V220 H0 Z" />
    </svg>
  );
}

export function Hero({
  path,
  units,
  eyebrow,
  title,
  children,
  back,
  photo,
}: {
  path: string;
  units: Units;
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  children?: React.ReactNode;
  back?: boolean;
  /** A current webcam photo shown behind the header, with its caption. */
  photo?: { src: string; caption: string };
}) {
  return (
    <header className={`hero${photo ? " has-photo" : ""}`}>
      {photo && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- hotlinked webcam snapshot */}
          <img className="hero-photo" src={photo.src} alt="" fetchPriority="high" />
          <span className="hero-photo-cap">{photo.caption}</span>
        </>
      )}
      <div className="hero-inner container">
        <div className="hero-bar">
          <Link href={`/?units=${units}`} className="brand">
            <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M2 20 9 7l4 7 3-4 6 10Z" fill="currentColor" opacity="0.9" />
              <path d="M9 7l2.2 4-1.6-.6L8 12.5 7.4 10.6Z" fill="var(--hero-bg)" opacity="0.9" />
            </svg>
            PowPred
          </Link>
          <div className="hero-actions">
            <UnitToggle path={path} units={units} />
            <Account />
          </div>
        </div>
        {back && (
          <Link href={`/?units=${units}`} className="hero-back">
            ← All resorts
          </Link>
        )}
        {eyebrow && <div className="hero-eyebrow">{eyebrow}</div>}
        <h1 className="hero-title">{title}</h1>
        {children}
      </div>
      <Ridges />
    </header>
  );
}
