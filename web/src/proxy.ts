import { clerkMiddleware } from "@clerk/nextjs/server";

// Makes the sign-in session available to server actions. No page requires sign-in:
// viewing is public, and the add/remove actions check for a user themselves.
export default clerkMiddleware();

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
