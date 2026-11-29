import type { Webcam } from "./api";

/** "Mammoth Mountain - Village Cam Village" → "Village Cam Village" for a resort named "Mammoth Mountain". */
export function camTitle(title: string, resortName: string): string {
  const first = resortName.split(/\s+/)[0]?.toLowerCase();
  const m = title.match(/^(.+?)\s+-\s+(.+)$/);
  if (m && first && m[1].toLowerCase().includes(first)) return m[2].trim();
  return title.replace(/\s{2,}/g, " ").trim();
}

/** How old a snapshot is, from the API's age in hours (measured when the API answered). */
export function camAge(hours: number | null): string {
  if (hours == null) return "";
  const min = Math.max(0, Math.round(hours * 60));
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}

/** Cameras with a photo from the last 24 hours, featured first. */
export function freshCams(cams: Webcam[] | undefined): Webcam[] {
  return (cams ?? []).filter((c) => !c.stale);
}
