import { runPowder } from "@/lib/email/jobs";

// Run by Vercel Schedules (schedule "powder-alerts" in vercel.json). The route is public, so it
// only runs with the CRON_SECRET that Vercel sends; the job itself sends at most once per period.
export const maxDuration = 300;

export async function POST(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const result = await runPowder();
  console.log("powder-alerts", JSON.stringify(result));
  return Response.json(result);
}
