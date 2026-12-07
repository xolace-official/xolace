import type { PackForSale } from "@/features/purchases/credit-packs";
import { IDLE } from "@/features/purchases/pack-purchase-model";
import {
	type ActivityEntry,
	activityView,
} from "@/features/settings/plus-credits/activity/activity-model";
import { packsView } from "@/features/settings/plus-credits/packs/packs-model";
import { planView } from "@/features/settings/plus-credits/plan/plan-model";
import type { PlusCredits } from "@/features/settings/plus-credits/plus-credits-data";
import { balanceView } from "@/features/settings/plus-credits/plus-credits-model";

const ignore = () => undefined;

export const PLUS_CREDITS_ACTIONS: PlusCredits["actions"] = {
	buyPack: ignore,
	manage: ignore,
	openPiece: ignore,
	openPlus: ignore,
	restore: ignore,
};

const REFILLS_ON = "2026-12-01";
const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 24, 12);

const PACKS: PackForSale[] = [
	{ credits: 240, id: "xolace_credits_240", minutes: 4, price: "$0.99" },
	{ credits: 1200, id: "xolace_credits_1200", minutes: 20, price: "$3.99" },
	{ credits: 3600, id: "xolace_credits_3600", minutes: 60, price: "$9.99" },
];

const entry = (
	kind: ActivityEntry["kind"],
	credits: number,
	daysAgo: number,
	pending = false
): ActivityEntry => ({
	at: NOW - daysAgo * DAY,
	credits,
	id: `${kind}-${daysAgo}`,
	kind,
	pending,
});

const ACTIVITY: ActivityEntry[] = [
	entry("talk", -540, 0),
	entry("goodwill", 600, 1),
	entry("pack", 1200, 3),
	entry("talk", -95, 5),
	entry("packRefund", -1200, 8),
	entry("pack", 1200, 9),
	entry("plusStarted", 1500, 12),
	entry("refill", 300, 23),
];

const FREE_BALANCE = balanceView({
	allotted: 180,
	purchased: 1200,
	refillsOn: REFILLS_ON,
	settling: false,
});

export const STATE_FREE: PlusCredits["state"] = {
	activity: activityView(ACTIVITY.slice(1), "UTC"),
	balance: FREE_BALANCE,
	packs: packsView(PACKS, IDLE),
	plan: planView("free", null),
	restoring: false,
};

export const STATE_PLUS: PlusCredits["state"] = {
	activity: activityView(ACTIVITY, "UTC"),
	balance: balanceView({
		allotted: 1260,
		purchased: 600,
		refillsOn: REFILLS_ON,
		settling: false,
	}),
	packs: packsView(PACKS, IDLE),
	plan: planView("plus", {
		period: "annual",
		price: "$39.99",
		renewsOn: "2027-03-03",
		willRenew: true,
	}),
	restoring: false,
};

export const STATE_PLUS_ENDING: PlusCredits["state"] = {
	...STATE_PLUS,
	plan: planView("plus", {
		period: "monthly",
		price: "$4.99",
		renewsOn: "2026-12-14",
		willRenew: false,
	}),
};

/** A gifted Plus month running out, two more waiting (#1029). */
export const STATE_PLUS_WAITING: PlusCredits["state"] = {
	...STATE_PLUS,
	plan: planView(
		"plus",
		{ period: null, price: null, renewsOn: "2027-01-07", willRenew: false },
		2
	),
};

export const STATE_LOADING: PlusCredits["state"] = {
	activity: activityView(undefined),
	balance: balanceView(undefined),
	packs: null,
	plan: planView("loading", null),
	restoring: false,
};

export const STATE_SETTLING: PlusCredits["state"] = {
	...STATE_FREE,
	activity: activityView([entry("talk", -300, 0, true), ...ACTIVITY], "UTC"),
	balance: balanceView({
		allotted: 0,
		purchased: 0,
		refillsOn: REFILLS_ON,
		settling: true,
	}),
};

export const STATE_NO_PACKS: PlusCredits["state"] = {
	...STATE_FREE,
	activity: activityView([], "UTC"),
	balance: balanceView({
		allotted: 300,
		purchased: 0,
		refillsOn: REFILLS_ON,
		settling: false,
	}),
	packs: packsView([], IDLE),
};

export const STATE_BUYING: PlusCredits["state"] = {
	...STATE_FREE,
	packs: packsView(PACKS, { packId: "xolace_credits_1200", step: "buying" }),
};

export const STATE_ARRIVED: PlusCredits["state"] = {
	...STATE_FREE,
	packs: packsView(PACKS, { packId: "xolace_credits_1200", step: "arrived" }),
};

export const STATE_RESTORING: PlusCredits["state"] = {
	...STATE_FREE,
	restoring: true,
};
