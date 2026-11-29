import { NextResponse, type NextRequest } from "next/server";
import { searchCatalog } from "@/lib/api";

/** Resort search for the "Add a resort" box. Forwards to the API on the server. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ results: [] });
  return NextResponse.json({ results: await searchCatalog(q) });
}
