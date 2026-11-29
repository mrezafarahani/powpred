import { ImageResponse } from "next/og";
import { getResortDetail } from "@/lib/api";
import { dayName } from "@/lib/format";

// The picture shown when a resort link is shared in Messages, WhatsApp, email, etc.
export const alt = "PowPred 7-day ski forecast";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const LEVEL = (s: number | null) =>
  s == null ? "#5b6573" : s >= 85 ? "#1c5fae" : s >= 70 ? "#6aa3d8" : s >= 50 ? "#a7b1bc" : s >= 30 ? "#ef9f86" : "#c8402d";

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const data = /^[a-z0-9-]{1,80}$/.test(id) ? await getResortDetail(id).catch(() => null) : null;
  const name = data?.resort.name ?? "PowPred";
  const week = data?.score.week;
  const days = data?.score.days ?? [];

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", position: "relative", background: "linear-gradient(180deg,#0d1d31,#1a3556 55%,#2f5a86)", color: "#fff", fontFamily: "sans-serif" }}>
        {/* Mountain ridges; a photo background would make the PNG too large for WhatsApp previews. */}
        <svg width="1200" height="260" viewBox="0 0 1440 220" preserveAspectRatio="none" style={{ position: "absolute", left: 0, bottom: 0 }}>
          <path fill="rgba(255,255,255,0.08)" d="M0 150 L120 92 L210 128 L330 52 L430 110 L540 70 L640 120 L760 40 L880 108 L980 76 L1090 130 L1210 64 L1330 112 L1440 84 V220 H0 Z" />
          <path fill="rgba(255,255,255,0.12)" d="M0 180 L90 140 L200 170 L300 118 L420 166 L520 132 L650 176 L780 120 L900 168 L1010 136 L1130 178 L1250 130 L1360 170 L1440 150 V220 H0 Z" />
        </svg>
        <div style={{ position: "relative", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: "56px 64px", width: "100%" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", fontSize: 28, opacity: 0.8, letterSpacing: 2 }}>POWPRED · 7-DAY SKI FORECAST</div>
              <div style={{ display: "flex", fontSize: 76, fontWeight: 800, marginTop: 8, lineHeight: 1.05 }}>{name}</div>
            </div>
            {week?.score != null && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end" }}>
                <div style={{ display: "flex", fontSize: 120, fontWeight: 800, lineHeight: 1 }}>{week.score}</div>
                <div style={{ display: "flex", fontSize: 28, opacity: 0.85 }}>{`WEEK · ${week.label.toUpperCase()}`}</div>
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 14 }}>
            {days.slice(0, 7).map((d) => (
              <div key={d.date} style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10, flex: 1, background: "rgba(255,255,255,0.12)", borderRadius: 18, padding: "16px 0" }}>
                <div style={{ display: "flex", fontSize: 24, opacity: 0.85 }}>{dayName(d.date, data?.score.local_date).replace("Tomorrow", "Tmrw").toUpperCase()}</div>
                <div style={{ display: "flex", fontSize: 40, fontWeight: 800, background: LEVEL(d.score), color: d.score != null && d.score >= 85 ? "#fff" : "#0b121b", borderRadius: 12, padding: "4px 16px" }}>
                  {d.score ?? "–"}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    ),
    size,
  );
}
