"use client";

import { useOptimistic, useState, useTransition } from "react";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { toggleStarAction } from "@/app/actions";
import { track } from "@vercel/analytics";

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z"
        fill={filled ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Adds a resort to, or removes it from, the signed-in user's "My resorts". */
export function StarButton({ resortId, name, starred, className = "" }: { resortId: string; name: string; starred: boolean; className?: string }) {
  const { isSignedIn } = useAuth();
  const [shown, setShown] = useOptimistic(starred);
  const [, startTransition] = useTransition();
  const [error, setError] = useState(false);
  const label = shown ? `Remove ${name} from My resorts` : `Add ${name} to My resorts`;

  if (!isSignedIn) {
    return (
      <SignInButton mode="modal">
        <button type="button" className={`star ${className}`} aria-label={`Sign in to save ${name} to My resorts`} onClick={() => track("sign_in_click", { from: "star" })} title="Sign in to save to My resorts">
          <StarIcon filled={false} />
        </button>
      </SignInButton>
    );
  }
  return (
    <button
      type="button"
      className={`star ${shown ? "on" : ""} ${error ? "err" : ""} ${className}`}
      aria-pressed={shown}
      aria-label={label}
      title={error ? "Couldn't save. Try again." : label}
      onClick={() =>
        startTransition(async () => {
          setError(false);
          setShown(!shown);
          const r = await toggleStarAction(resortId, !shown);
          if ("error" in r) setError(true);
          else track(shown ? "resort_unsaved" : "resort_saved", { resort: resortId });
        })
      }
    >
      <StarIcon filled={shown} />
    </button>
  );
}
