import { handleSchedule } from "@vercel/schedules";
import { processNfcLifecycle } from "@/services/commerce/nfc-lifecycle";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
export const POST = handleSchedule(async () => { await processNfcLifecycle(); });
