"use client";

import { useOptimistic, useState, useTransition } from "react";
import { track } from "@vercel/analytics";
import { setEmailUpdatesAction } from "@/app/actions";

/** Switch for the weekly outlook and powder alert emails. */
export function EmailToggle({ on }: { on: boolean }) {
  const [shown, setShown] = useOptimistic(on);
  const [, startTransition] = useTransition();
  const [error, setError] = useState(false);
  return (
    <label className="email-toggle">
      <input
        type="checkbox"
        role="switch"
        checked={shown}
        onChange={(e) => {
          const next = e.target.checked;
          startTransition(async () => {
            setError(false);
            setShown(next);
            const r = await setEmailUpdatesAction(next);
            if ("error" in r) setError(true);
            else track("email_updates", { on: next });
          });
        }}
      />
      <span>
        <b>Email me about my resorts</b>
        <span className="muted small">
          {error ? " Couldn't save. Try again." : " A weekly outlook on Thursday evenings, and a powder alert when one of them is forecast 6″+ of snow."}
        </span>
      </span>
    </label>
  );
}
