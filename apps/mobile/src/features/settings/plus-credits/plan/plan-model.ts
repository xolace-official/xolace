import type { PlusStatus } from "@/features/purchases/plus-status";
import { PLUS_CREDITS_COPY as C } from "../copy";

const FULL_DAY = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "long",
	timeZone: "UTC",
	year: "numeric",
});
/** "3 March 2027" for a local date ("YYYY-MM-DD"). */
const fullDayOf = (date: string) =>
	FULL_DAY.format(new Date(`${date}T00:00:00Z`));

/** The local date ("YYYY-MM-DD") an instant falls on in `timeZone` (the device's by default). */
export const localDate = (iso: string, timeZone?: string) =>
	new Intl.DateTimeFormat("en-CA", {
		day: "2-digit",
		month: "2-digit",
		timeZone,
		year: "numeric",
	}).format(new Date(iso));

/** The active Plus entitlement, as RevenueCat's customer info has it. */
type PlusEntitlement = {
	productIdentifier: string;
	expirationDate: string | null;
	willRenew: boolean;
};

/** A package of the Plus offering, as RevenueCat has it. */
type PlusPackage = {
	packageType: string;
	product: {
		identifier: string;
		priceString: string;
		subscriptionPeriod?: string | null;
	};
};

export type PlusPlan = {
	period: "annual" | "monthly" | null;
	/** The store's localized price, e.g. "$39.99". */
	price: string | null;
	/** The local date it renews, or ends when it won't renew. */
	renewsOn: string | null;
	willRenew: boolean;
};

/** Google ids carry the base plan ("product:base-plan"); Apple's don't. */
const productOf = (id: string) => id.split(":")[0];

/**
 * The offering's package for an entitlement's product: the exact id first,
 * else the one package with the same product. Google's plans can share a
 * product ("xolace_plus:monthly", "xolace_plus:annual"), so a product
 * that two packages share names neither.
 */
function packageFor(
	productIdentifier: string,
	packages: readonly PlusPackage[]
): PlusPackage | undefined {
	const exact = packages.find(
		(p) => p.product.identifier === productIdentifier
	);
	if (exact) {
		return exact;
	}
	const product = productOf(productIdentifier);
	const same = packages.filter(
		(p) => productOf(p.product.identifier) === product
	);
	return same.length === 1 ? same[0] : undefined;
}

function periodOf(pkg: PlusPackage): PlusPlan["period"] {
	const period = pkg.product.subscriptionPeriod;
	if (pkg.packageType === "ANNUAL" || period === "P1Y") {
		return "annual";
	}
	if (pkg.packageType === "MONTHLY" || period === "P1M") {
		return "monthly";
	}
	return null;
}

/**
 * The plan behind an active Plus entitlement: its period and price from the
 * offering's package for the same product, and when it renews (or ends).
 * A product the offering doesn't sell (a promotion, a retired plan) has
 * neither. Null without an entitlement.
 */
export function plusPlanFrom(
	entitlement: PlusEntitlement | null,
	packages: readonly PlusPackage[],
	timeZone?: string
): PlusPlan | null {
	if (!entitlement) {
		return null;
	}
	const pkg = packageFor(entitlement.productIdentifier, packages);
	return {
		period: pkg ? periodOf(pkg) : null,
		price: pkg?.product.priceString ?? null,
		renewsOn: entitlement.expirationDate
			? localDate(entitlement.expirationDate, timeZone)
			: null,
		willRenew: entitlement.willRenew,
	};
}

export type PlanView =
	| { kind: "loading" }
	| { kind: "free"; title: string; line: string }
	| {
			kind: "plus";
			title: string;
			price: string | null;
			renewal: string | null;
	  };

/**
 * The Xolace+ section: a free user's way to the paywall; a Plus user's
 * plan, price and renewal (or end) date. Neutral while Plus status loads:
 * nothing locked, nothing offered.
 */
export function planView(plus: PlusStatus, plan: PlusPlan | null): PlanView {
	if (plus === "loading") {
		return { kind: "loading" };
	}
	if (plus === "free") {
		return { kind: "free", ...C.plan.free };
	}
	const period = plan?.period ?? null;
	let price = plan?.price ?? null;
	if (price && period) {
		price = C.plan.price[period](price);
	}
	let renewal: string | null = null;
	if (plan?.renewsOn) {
		const day = fullDayOf(plan.renewsOn);
		renewal = plan.willRenew ? C.plan.renews(day) : C.plan.ends(day);
	}
	return {
		kind: "plus",
		price,
		renewal,
		title: period ? C.plan[period] : C.plan.plus,
	};
}
