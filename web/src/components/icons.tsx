import type { SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { size?: number; title?: string };

function Svg({ size = 18, title, children, ...rest }: P & { children: React.ReactNode }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      {...rest}
    >
      {title && <title>{title}</title>}
      {children}
    </svg>
  );
}

export const Snowflake = (p: P) => (
  <Svg {...p}>
    <path d="M12 2v20M4.2 6.5l15.6 11M19.8 6.5l-15.6 11" />
    <path d="M9.5 3.5 12 6l2.5-2.5M9.5 20.5 12 18l2.5 2.5M3.3 9.8l3.4.9-.9 3.4M20.7 14.2l-3.4-.9.9-3.4M3.3 14.2l3.4-.9-.9-3.4M20.7 9.8l-3.4.9.9 3.4" />
  </Svg>
);

export const Sun = (p: P) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
  </Svg>
);

/** Refrozen / icy surface: a crystal over a hard line. */
export const Ice = (p: P) => (
  <Svg {...p}>
    <path d="M12 3 17 10 12 17 7 10Z" />
    <path d="M12 3v14M7 10h10M3 21h18" />
  </Svg>
);

export const Cloud = (p: P) => (
  <Svg {...p}>
    <path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 9.3 4.4 4.4 0 0 0 7 18Z" />
  </Svg>
);

export const Drop = (p: P) => (
  <Svg {...p}>
    <path d="M12 3s6 6.4 6 10.5A6 6 0 0 1 6 13.5C6 9.4 12 3 12 3Z" />
  </Svg>
);

export const Wind = (p: P) => (
  <Svg {...p}>
    <path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8" />
  </Svg>
);

export const Thermo = (p: P) => (
  <Svg {...p}>
    <path d="M14 14.8V4a2 2 0 1 0-4 0v10.8a4 4 0 1 0 4 0Z" />
  </Svg>
);

export const Layers = (p: P) => (
  <Svg {...p}>
    <path d="m12 3 9 5-9 5-9-5 9-5Z" />
    <path d="m3 13 9 5 9-5" />
  </Svg>
);

export const Lift = (p: P) => (
  <Svg {...p}>
    <path d="M2 4l20 5" />
    <path d="M12 6.5V11M8 11h8v5a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2v-5Z" />
  </Svg>
);

export const Trail = (p: P) => (
  <Svg {...p}>
    <path d="m3 20 6-12 4 6 3-4 5 10Z" />
  </Svg>
);

export const ArrowLeft = (p: P) => (
  <Svg {...p}>
    <path d="M19 12H5M11 18l-6-6 6-6" />
  </Svg>
);

export type DayKind = "snow" | "refreeze" | "melt" | "rain" | "calm";

export function dayKind(d: { snows: boolean; refreezes: boolean; melts: boolean; rain_mm?: number }): DayKind {
  if ((d.rain_mm ?? 0) >= 2) return "rain";
  if (d.snows) return "snow";
  if (d.refreezes) return "refreeze";
  if (d.melts) return "melt";
  return "calm";
}

const KIND_TITLE: Record<DayKind, string> = {
  snow: "New snow",
  refreeze: "Refrozen surface",
  melt: "Above freezing",
  rain: "Rain",
  calm: "No new snow",
};

export function DayIcon({ kind, size = 18 }: { kind: DayKind; size?: number }) {
  const title = KIND_TITLE[kind];
  switch (kind) {
    case "snow":
      return <Snowflake size={size} title={title} />;
    case "refreeze":
      return <Ice size={size} title={title} />;
    case "melt":
      return <Sun size={size} title={title} />;
    case "rain":
      return <Drop size={size} title={title} />;
    default:
      return <Cloud size={size} title={title} />;
  }
}
