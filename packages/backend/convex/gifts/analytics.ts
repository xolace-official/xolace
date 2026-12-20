import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { ErrorCode } from "../lib/shared";
import { posthog } from "../posthog";
import type { GiftOfferMoment } from "./offerSeasons";

type GiftEvent =
	| { event: "gift_claimed"; properties: { kind: "credits" | "plus_month" } }
	| { event: "gift_claim_refused"; properties: { reason: ErrorCode } }
	| { event: "gift_offer_shown"; properties: { moment: GiftOfferMoment } };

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
