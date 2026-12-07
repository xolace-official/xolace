import type { Id } from "@xolace/backend/dataModel";
import type { GiftPurchase } from "../gift-purchase-model";
import type { Give } from "../give-data";
import {
	type GivenGift,
	giftCard,
	givenView,
	offersView,
	signView,
	statusLine,
} from "../give-model";

const OFFERS = [
	{
		credits: 240,
		id: "xolace_gift_credits_240",
		kind: "credits" as const,
		price: "$0.99",
	},
	{
		credits: 1200,
		id: "xolace_gift_credits_1200",
		kind: "credits" as const,
		price: "$4.49",
	},
	{
		credits: 3600,
		id: "xolace_gift_credits_3600",
		kind: "credits" as const,
		price: "$12.99",
	},
	{ id: "xolace_gift_plus_month", kind: "plus_month" as const, price: "$7.99" },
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
	closeCare: () => undefined,
	copyCode: () => undefined,
	setName: () => undefined,
	setNote: () => undefined,
	share: () => undefined,
	show: () => undefined,
};

const UNSIGNED = signView({ name: "", note: "", refusal: null });

export const GIVE_FIRST: Give["state"] = {
	card: null,
	care: false,
	given: [],
	offers: offersView(OFFERS, IDLE),
	picked: null,
	sign: UNSIGNED,
	status: null,
};

/** A note the check gave back to edit (#1026): its line under the fields. */
export const GIVE_REFUSED: Give["state"] = {
	...GIVE_FIRST,
	sign: signView({
		name: "Kofi",
		note: "Happy birthday! Call me on 024 555 0199 when you get this.",
		refusal:
			"A gift’s note can’t carry contact details, since anyone with its link can read it. Could you take them out?",
	}),
};

/** A note that read as a crisis (#1026): the care sheet over the screen. */
export const GIVE_CARE: Give["state"] = {
	...GIVE_FIRST,
	care: true,
	sign: signView({
		name: "",
		note: "I don't think I'll be around much longer.",
		refusal:
			"This can’t go with the gift. If things feel heavy, you don’t have to hold them alone.",
	}),
};

/** The name and note being checked after a size was tapped (#1026). */
export const GIVE_CHECKING: Give["state"] = {
	...GIVE_FIRST,
	offers: offersView(OFFERS, IDLE, "xolace_gift_credits_1200"),
	sign: signView({
		name: "Kofi",
		note: "Happy birthday, Ama. Thinking of you this week.",
		refusal: null,
	}),
};

export const GIVE_READY: Give["state"] = {
	card: READY,
	care: false,
	given: GIVEN,
	offers: offersView(OFFERS, IDLE),
	picked: null,
	sign: UNSIGNED,
	status: null,
};

const RECORDING: GiftPurchase = {
	known: ["g_old"],
	productId: "xolace_gift_credits_1200",
	step: "recording",
};

export const GIVE_RECORDING: Give["state"] = {
	card: null,
	care: false,
	given: GIVEN.slice(1),
	offers: offersView(OFFERS, RECORDING),
	picked: null,
	sign: UNSIGNED,
	status: statusLine(RECORDING),
};

export const GIVE_LOADING: Give["state"] = {
	card: null,
	care: false,
	given: undefined,
	offers: null,
	picked: null,
	sign: UNSIGNED,
	status: null,
};
