import type { Id } from "@xolace/backend/dataModel";
import type { GiftPurchase } from "../gift-purchase-model";
import type { Give } from "../give-data";
import {
	type GivenGift,
	giftCard,
	givenView,
	offersView,
	statusLine,
} from "../give-model";

const OFFERS = [
	{ credits: 240, id: "xolace_gift_credits_240", price: "$0.99" },
	{ credits: 1200, id: "xolace_gift_credits_1200", price: "$4.49" },
	{ credits: 3600, id: "xolace_gift_credits_3600", price: "$12.99" },
];

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const day = (ms: number) => DAY.format(ms);

const GIFTS: GivenGift[] = [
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
];

const GIVEN = givenView(GIFTS, day);

const READY = giftCard({ giftId: "g_new", step: "ready" }, null, GIFTS, day);
const IDLE: GiftPurchase = { step: "idle" };

/** A fixture's taps do nothing: the states only draw. */
export const GIVE_ACTIONS: Give["actions"] = {
	buy: () => undefined,
	copyCode: () => undefined,
	share: () => undefined,
	show: () => undefined,
};

export const GIVE_FIRST: Give["state"] = {
	card: null,
	given: [],
	offers: offersView(OFFERS, IDLE),
	picked: null,
	status: null,
};

export const GIVE_READY: Give["state"] = {
	card: READY,
	given: GIVEN,
	offers: offersView(OFFERS, IDLE),
	picked: null,
	status: null,
};

const RECORDING: GiftPurchase = {
	known: ["g_old"],
	productId: "xolace_gift_credits_1200",
	step: "recording",
};

export const GIVE_RECORDING: Give["state"] = {
	card: null,
	given: GIVEN.slice(1),
	offers: offersView(OFFERS, RECORDING),
	picked: null,
	status: statusLine(RECORDING),
};

export const GIVE_LOADING: Give["state"] = {
	card: null,
	given: undefined,
	offers: null,
	picked: null,
	status: null,
};
