import type { Id } from "@xolace/backend/dataModel";
import type { GiftPurchase } from "../gift-purchase-model";
import type { Give } from "../give-data";
import { givenView, offersView, type ReadyView } from "../give-model";

const OFFERS = [
	{ credits: 240, id: "xolace_gift_credits_240", price: "$0.99" },
	{ credits: 1200, id: "xolace_gift_credits_1200", price: "$3.99" },
	{ credits: 3600, id: "xolace_gift_credits_3600", price: "$9.99" },
];

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const day = (ms: number) => DAY.format(ms);

const GIVEN = givenView(
	[
		{
			claimed: false,
			code: "K7QX-29PM",
			createdAt: Date.UTC(2026, 11, 6, 12),
			credits: 1200,
			id: "g_new" as Id<"gifts">,
			kind: "credits",
			link: "https://www.xolaceinc.com/gift/K7QX-29PM",
		},
		{
			claimed: true,
			code: "H4WN-8RTB",
			createdAt: Date.UTC(2026, 10, 14, 9),
			credits: 240,
			id: "g_old" as Id<"gifts">,
			kind: "credits",
			link: "https://www.xolaceinc.com/gift/H4WN-8RTB",
		},
	],
	day
);

const READY: ReadyView = {
	code: "K7QX-29PM",
	id: "g_new" as Id<"gifts">,
	line: "Send them the link, or read them the code. It never expires.",
	link: "https://www.xolaceinc.com/gift/K7QX-29PM",
	title: "1,200 credits, ready to give",
};

const IDLE: GiftPurchase = { step: "idle" };

/** A fixture's taps do nothing: the states only draw. */
export const GIVE_ACTIONS: Give["actions"] = {
	buy: () => undefined,
	copyCode: () => undefined,
	share: () => undefined,
};

export const GIVE_FIRST: Give["state"] = {
	given: [],
	offers: offersView(OFFERS, IDLE),
	ready: null,
	status: null,
};

export const GIVE_READY: Give["state"] = {
	given: GIVEN,
	offers: offersView(OFFERS, IDLE),
	ready: READY,
	status: null,
};

export const GIVE_RECORDING: Give["state"] = {
	given: GIVEN.slice(1),
	offers: offersView(OFFERS, {
		known: [],
		productId: "xolace_gift_credits_1200",
		step: "recording",
	}),
	ready: null,
	status: "Making your gift…",
};

export const GIVE_LOADING: Give["state"] = {
	given: undefined,
	offers: null,
	ready: null,
	status: null,
};
