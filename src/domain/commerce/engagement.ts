import { z } from "zod";
import type { AnalyticsEvent, AnalyticsParameters } from "./analytics";

export const engagementEvents = ["page_view", "view_item", "studio_open", "studio_interaction", "studio_artwork_used", "price_simulation", "shipping_quote_requested", "shipping_quote", "shipping_quote_failed"] as const;
export const engagementSources = ["studio", "product", "checkout", "quote"] as const;
export const engagementInteractions = ["text", "background", "layout", "product", "image", "restore", "quantity", "artwork_count", "quantity_table"] as const;
export const engagementSchema = z.object({
  name: z.enum(engagementEvents),
  eventId: z.string().uuid().optional(),
  traffic: z.object({ consent: z.literal(true), browserId: z.string().uuid() }).strict().optional(),
  productId: z.string().uuid().optional(), quantity: z.number().int().min(1).max(1000000).optional(),
  artworkCount: z.number().int().min(1).max(10).optional(), source: z.enum(engagementSources).optional(),
  interaction: z.enum(engagementInteractions).optional(), result: z.enum(["success", "empty", "error"]).optional(),
}).strict().superRefine((event, context) => {
  if (event.traffic && !event.eventId) context.addIssue({ code: "custom", path: ["traffic"], message: "Evento necessário para medição com consentimento." });
  if (["view_item", "price_simulation"].includes(event.name) && !event.productId) context.addIssue({ code: "custom", path: ["productId"], message: "Produto necessário para esta métrica." });
  if (event.name.startsWith("shipping_quote") && !event.source) context.addIssue({ code: "custom", path: ["source"], message: "Etapa de consulta necessária." });
});
export type EngagementEvent = z.infer<typeof engagementSchema>;
export type EngagementInteraction = typeof engagementInteractions[number];

export function engagementPayload(name: AnalyticsEvent, parameters: AnalyticsParameters): EngagementEvent | null {
  if (!(engagementEvents as readonly string[]).includes(name)) return null;
  const productId = parameters.items?.length === 1 ? parameters.items[0].item_id : undefined;
  const parsed = engagementSchema.safeParse({ name,
    ...(productId && z.string().uuid().safeParse(productId).success ? { productId } : {}),
    ...(parameters.quantity !== undefined ? { quantity: parameters.quantity } : {}),
    ...(parameters.artwork_count !== undefined ? { artworkCount: parameters.artwork_count } : {}),
    ...(parameters.event_source ? { source: parameters.event_source } : {}),
    ...(parameters.interaction ? { interaction: parameters.interaction } : {}),
    ...(parameters.result ? { result: parameters.result } : {}),
  });
  return parsed.success ? parsed.data : null;
}

export type CommerceEngagementReport = {
  available: boolean; since: string | null;
  summary: { pageViews: number; productViews: number; studioOpens: number; studioInteractions: number; studioUsed: number; priceSimulations: number; shippingRequests: number; shippingSuccess: number; shippingEmpty: number; shippingFailed: number };
  daily: { day: string; productViews: number; studioOpens: number; priceSimulations: number; shippingRequests: number }[];
  products: { id: string; name: string; views: number; simulations: number; shippingRequests: number }[];
  quantities: { quantity: number; simulations: number }[];
  studio: { interaction: string; count: number }[];
  shipping: { source: string; requests: number; success: number; empty: number; failed: number }[];
};
export const emptyEngagementReport = (available = true): CommerceEngagementReport => ({ available, since: null,
  summary: { pageViews: 0, productViews: 0, studioOpens: 0, studioInteractions: 0, studioUsed: 0, priceSimulations: 0, shippingRequests: 0, shippingSuccess: 0, shippingEmpty: 0, shippingFailed: 0 }, daily: [], products: [], quantities: [], studio: [], shipping: [],
});
