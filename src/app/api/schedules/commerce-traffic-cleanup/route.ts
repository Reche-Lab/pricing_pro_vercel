import { handleSchedule } from "@vercel/schedules";
import { purgeExpiredCommerceTraffic } from "@/repositories/commerce-traffic";
export const runtime = "nodejs";
export const maxDuration = 30;
export const dynamic = "force-dynamic";
export const POST = handleSchedule(async metadata => {
  if (metadata.name !== "commerce-traffic-cleanup") throw new Error("Unexpected traffic cleanup schedule.");
  if (process.env.VERCEL_ENV !== "production") return;
  let removed = 0;
  for (let batch = 0; batch < 10; batch++) {
    const count = await purgeExpiredCommerceTraffic(); removed += count;
    if (count < 1000) break;
  }
  console.info("Commerce traffic retention cleanup completed.", { removed });
});
