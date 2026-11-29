"use client";

import { SignInButton, UserButton, useAuth } from "@clerk/nextjs";

/** Sign-in button, or the user's avatar menu once signed in. */
export function Account() {
  const { isLoaded, isSignedIn } = useAuth();
  if (!isLoaded) return <span className="account-slot" aria-hidden="true" />;
  if (isSignedIn) {
    return (
      <span className="account-slot">
        <UserButton />
      </span>
    );
  }
  return (
    <SignInButton mode="modal">
      <button type="button" className="signin">
        Sign in
      </button>
    </SignInButton>
  );
}
