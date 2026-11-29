"use client";

import { useEffect, useId, useRef, useState } from "react";
import { track } from "@vercel/analytics";

function ShareIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </svg>
  );
}

/**
 * Share a resort. Phones open the system share sheet (Messages, WhatsApp, Mail…);
 * elsewhere a small menu offers text, WhatsApp, email and copy link.
 */
export function ShareButton({ url, title, text, resortId, className = "" }: { url: string; title: string; text: string; resortId: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const menuId = useId();
  const wrap = useRef<HTMLDivElement>(null);
  const message = `${text}\n${url}`;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  async function onShare() {
    const touch = window.matchMedia("(pointer: coarse)").matches;
    if (touch && typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text, url });
        track("share", { resort: resortId, via: "system" });
      } catch {
        // The person closed the share sheet.
      }
      return;
    }
    setOpen((o) => !o);
  }

  const pick = (via: string) => {
    track("share", { resort: resortId, via });
    setOpen(false);
  };

  return (
    <div className={`share ${className}`} ref={wrap}>
      <button type="button" className="share-btn" onClick={onShare} aria-expanded={open} aria-controls={menuId}>
        <ShareIcon /> Share
      </button>
      {open && (
        <div className="share-menu" id={menuId} role="menu">
          <a role="menuitem" href={`sms:?&body=${encodeURIComponent(message)}`} onClick={() => pick("sms")}>
            Text message
          </a>
          <a role="menuitem" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" onClick={() => pick("whatsapp")}>
            WhatsApp
          </a>
          <a role="menuitem" href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(message)}`} onClick={() => pick("email")}>
            Email
          </a>
          <button
            type="button"
            role="menuitem"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(url);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              } catch {
                window.prompt("Copy this link", url);
              }
              track("share", { resort: resortId, via: "copy" });
            }}
          >
            {copied ? "Link copied ✓" : "Copy link"}
          </button>
        </div>
      )}
    </div>
  );
}
