/** Sort options for the home page; shared by the server page and the client controls. */
export type SortKey = "week" | "next" | "best" | "snow" | "base" | "terrain" | "trend";

export const SORTS: { key: SortKey; label: string }[] = [
  { key: "week", label: "Week score" },
  { key: "next", label: "First day's score" },
  { key: "best", label: "Best single day" },
  { key: "snow", label: "Most new snow" },
  { key: "base", label: "Deepest base" },
  { key: "terrain", label: "Most runs open" },
  { key: "trend", label: "Most improving" },
];

export type PassFilter = "epic" | "ikon" | "none";

export const PASS_OPTIONS: { key: PassFilter; label: string }[] = [
  { key: "epic", label: "Epic" },
  { key: "ikon", label: "Ikon" },
  { key: "none", label: "No major pass" },
];

export function parsePassFilter(v: string): PassFilter[] {
  const keys = PASS_OPTIONS.map((o) => o.key) as string[];
  return [...new Set(v.split(",").filter((x) => keys.includes(x)))] as PassFilter[];
}
