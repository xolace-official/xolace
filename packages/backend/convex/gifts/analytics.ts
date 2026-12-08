/**
 * Gifts' server-side analytics (#1025): what the server decides about a
 * claim, and each gift offer it records as shown (#1035). Never a code, a
 * link, or anything linking the claimer's events to the giver; a failed
 * capture never fails the write. The store purchase, sharing a link and the
 * taps on a gift offer are the app's (`apps/mobile/src/lib/gift-analytics.ts`).
 */
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { ErrorCode } from "../lib/shared";
import { posthog } from "../posthog";
import type { GiftOfferMoment } from "./offerSeasons";

type GiftEvent =
	| { event: "gift_claimed"; properties: { kind: "credits" | "plus_month" } }
	| { event: "gift_claim_refused"; properties: { reason: ErrorCode } }
	| { event: "gift_offer_shown"; properties: { moment: GiftOfferMoment } };

/** Every key each event may carry; anything else is dropped before sending. */
const GIFT_EVENT_KEYS: { [E in GiftEvent as E["event"]]: readonly string[] } = {
	gift_claim_refused: ["reason"],
	gift_claimed: ["kind"],
	gift_offer_shown: ["moment"],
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
