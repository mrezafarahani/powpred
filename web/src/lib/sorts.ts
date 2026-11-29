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
