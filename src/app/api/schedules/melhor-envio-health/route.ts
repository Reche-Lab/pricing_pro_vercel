import { handleSchedule } from "@vercel/schedules";
import { runScheduledCarrierHealth } from "@/services/melhor-envio/health-scheduled-run";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 180;
export const POST = handleSchedule(runScheduledCarrierHealth);
