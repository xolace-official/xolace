import type { GiftOfferFacts } from "@/features/purchases/gift-offer-policy";

/** The gift offer (#1035): an in-app invitation, never pushed. Opens Give a gift. */
export const GIFT_OFFER_COPY = {
	caption: "Credits or a month of Xolace+, for someone you choose.",
	eyebrow: "Give a gift",
	hint: "Opens Give a gift",
	letter:
		"You just wrote to a stranger. Someone you know might like a little Xolace too.",
	paid: "If Xolace has helped, you can give some to someone close.",
	season: {
		december_holidays:
			"Giving this season? You can gift Xolace to someone you care about.",
		fathers_day:
			"Father's Day is near. You can gift Xolace to someone you care about.",
		mothers_day:
			"Mother's Day is near. You can gift Xolace to someone you care about.",
		world_mental_health_day:
			"World Mental Health Day is 10 October. You can gift Xolace to someone you care about.",
	} satisfies Record<NonNullable<GiftOfferFacts["season"]>, string>,
} as const;
