/**
 * Gifts' server-side analytics (#1025): what the server decides about a
 * claim. Never a code, a link, or anything linking the claimer's events to
 * the giver; a failed capture never fails the claim. The store purchase and
 * sharing a link are the app's (`apps/mobile/src/lib/gift-analytics.ts`).
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { ErrorCode } from "../lib/shared";
import { posthog } from "../posthog";

type GiftEvent =
	| { event: "gift_claimed"; properties: { kind: "credits" | "plus_month" } }
	| { event: "gift_claim_refused"; properties: { reason: ErrorCode } };

/** Every key each event may carry; anything else is dropped before sending. */
const GIFT_EVENT_KEYS: { [E in GiftEvent as E["event"]]: readonly string[] } = {
	gift_claim_refused: ["reason"],
	gift_claimed: ["kind"],
};

export async function captureGiftEvent(
	ctx: MutationCtx,
	distinctId: Id<"emotional_profiles">,
	{ event, properties }: GiftEvent
): Promise<void> {
	const allowed = GIFT_EVENT_KEYS[event];
	const kept = Object.fromEntries(
		Object.entries(properties).filter(
			([key, value]) => allowed.includes(key) && typeof value === "string"
		)
	);
	try {
		await posthog.capture(ctx, { distinctId, event, properties: kept });
	} catch (error) {
		console.error(`[gifts] ${event} capture failed`, error);
	}
}
