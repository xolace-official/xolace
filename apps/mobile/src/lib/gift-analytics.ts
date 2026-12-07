import type { PostHog } from "posthog-react-native";

/**
 * What the app tells PostHog about gifts (#1024, #1025): the store purchase,
 * sharing a gift's link, and claiming one. The server records the gift itself; no event is
 * sent from both sides. Here because two features send these: the
 * purchases module buys, the gifts feature shares.
 *
 * Never sent: a gift's code or link, or anything the giver typed. Only the
 * store product id, the gift's kind and a refusal's error code. Each event's keys are allowlisted
 * below; a failed capture never breaks the tap. Rules:
 * `.agents/rules/analytics.md`.
 */

type GiftPurchaseStep = "started" | "bought" | "cancelled" | "failed";
type Purchase = { product: string };

type GiftKind = "credits" | "plus_month";

type GiftClientEvents = {
	gift_claim_refused: { reason: string };
	gift_claimed: { kind: GiftKind };
	gift_link_shared: { kind: GiftKind };
	gift_purchase_bought: Purchase;
	gift_purchase_cancelled: Purchase;
	gift_purchase_failed: Purchase;
	gift_purchase_started: Purchase;
};
type GiftClientEvent = keyof GiftClientEvents;

const PURCHASE_KEYS = ["product"] as const;

/** Every key each event may carry; a key added to a type and not here fails to compile. */
const GIFT_CLIENT_EVENT_KEYS = {
	gift_claim_refused: ["reason"],
	gift_claimed: ["kind"],
	gift_link_shared: ["kind"],
	gift_purchase_bought: PURCHASE_KEYS,
	gift_purchase_cancelled: PURCHASE_KEYS,
	gift_purchase_failed: PURCHASE_KEYS,
	gift_purchase_started: PURCHASE_KEYS,
} as const satisfies {
	[E in GiftClientEvent]: readonly (keyof GiftClientEvents[E])[];
};

type Capture = Pick<PostHog, "capture">;

/** Only the event's allowlisted keys with a plain value; the rest never leave. */
export function allowlisted<E extends GiftClientEvent>(
	event: E,
	properties: GiftClientEvents[E]
): Record<string, string | number | boolean> {
	const allowed: readonly string[] = GIFT_CLIENT_EVENT_KEYS[event];
	const kept: Record<string, string | number | boolean> = {};
	for (const [key, value] of Object.entries(properties)) {
		if (
			allowed.includes(key) &&
			(typeof value === "string" ||
				typeof value === "number" ||
				typeof value === "boolean")
		) {
			kept[key] = value;
		}
	}
	return kept;
}

function capture<E extends GiftClientEvent>(
	posthog: Capture,
	event: E,
	properties: GiftClientEvents[E]
) {
	try {
		posthog.capture(event, allowlisted(event, properties));
	} catch (error) {
		console.error(`[gifts] ${event} capture failed`, error);
	}
}

/** A step of a gift's store purchase, for the product bought. */
export const trackGiftPurchase = (
	posthog: Capture,
	step: GiftPurchaseStep,
	product: string
) => capture(posthog, `gift_purchase_${step}`, { product });

/** The giver sent a gift's link through the share sheet. */
export const trackGiftLinkShared = (posthog: Capture, kind: GiftKind) =>
	capture(posthog, "gift_link_shared", { kind });

/** The recipient claimed a gift. */
export const trackGiftClaimed = (posthog: Capture, kind: GiftKind) =>
	capture(posthog, "gift_claimed", { kind });

/** A claim was refused, with its error code ("gift_code_unknown"…), never the code typed. */
export const trackGiftClaimRefused = (posthog: Capture, reason: string) =>
	capture(posthog, "gift_claim_refused", { reason });
