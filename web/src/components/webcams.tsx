"use client";

import { useEffect, useRef, useState } from "react";
import { track } from "@vercel/analytics";

export type CamView = { id: string; title: string; age: string; image: string; thumbnail: string; video: string | null };

// Only YouTube players are embedded; other live players open on their own site.
const embeddable = (url: string | null) => !!url && /^https:\/\/www\.youtube(-nocookie)?\.com\/embed\//.test(url);

/* eslint-disable @next/next/no-img-element -- camera snapshots are hotlinked from the resort's source, not optimized */

/** Grid of webcam snapshots; clicking one opens it full size with arrows between cameras. */
export function WebcamGrid({ cams, sourceUrl, hidden }: { cams: CamView[]; sourceUrl: string | null; hidden: number }) {
  const [open, setOpen] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open !== null && !d.open) d.showModal();
    if (open === null && d.open) d.close();
  }, [open]);

  const step = (by: number) => setOpen((i) => (i === null ? i : (i + by + cams.length) % cams.length));
  const cam = open !== null ? cams[open] : null;

  return (
    <>
      <div className="cams">
        {cams.map((c, i) => (
          <button key={c.id} type="button" className="cam" onClick={() => {
              setOpen(i);
              track("webcam_open", { video: !!c.video });
            }} aria-label={`${c.title}, ${c.age}. Open full size`}>
            <span className="cam-img">
              <img src={c.thumbnail} alt="" loading="lazy" decoding="async" />
              <span className="cam-age">{c.video ? `▶ Live · ${c.age}` : c.age}</span>
            </span>
            <span className="cam-title">{c.title}</span>
          </button>
        ))}
      </div>
      <p className="note">
        Snapshots refresh about hourly. Cameras belong to the resort
        {sourceUrl ? (
          <>
            {" "}
            · via{" "}
            <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
              OnTheSnow
            </a>
          </>
        ) : null}
        {hidden > 0 ? ` · ${hidden} camera${hidden === 1 ? "" : "s"} without a photo in 24 hours hidden` : ""}.
      </p>
      <dialog
        ref={dialog}
        className="cam-dialog"
        onClose={() => setOpen(null)}
        onClick={(e) => e.target === e.currentTarget && setOpen(null)}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") step(1);
          if (e.key === "ArrowLeft") step(-1);
        }}
        aria-label={cam ? cam.title : "Webcam"}
      >
        {cam && (
          <figure>
            {embeddable(cam.video) ? (
              <iframe src={cam.video!} title={cam.title} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
            ) : (
              <img src={cam.image} alt={cam.title} />
            )}
            <figcaption>
              <span>
                <b>{cam.title}</b> · {cam.age}
                {cam.video && !embeddable(cam.video) && (
                  <>
                    {" · "}
                    <a href={cam.video} target="_blank" rel="noopener noreferrer">
                      Watch live ↗
                    </a>
                  </>
                )}
              </span>
              <span className="cam-nav">
                {cams.length > 1 && (
                  <>
                    <button type="button" onClick={() => step(-1)} aria-label="Previous camera">
                      ←
                    </button>
                    <span>
                      {open! + 1} / {cams.length}
                    </span>
                    <button type="button" onClick={() => step(1)} aria-label="Next camera">
                      →
                    </button>
                  </>
                )}
                <button type="button" onClick={() => setOpen(null)} aria-label="Close">
                  ✕
                </button>
              </span>
            </figcaption>
          </figure>
        )}
      </dialog>
    </>
  );
}
