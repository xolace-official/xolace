import type { PlusStatus } from "@/features/purchases/plus-status";
import { formatLocalDate } from "../../day-format";
import { PLUS_CREDITS_COPY as C } from "../copy";
import { type Waiting, waitingOf } from "./waiting-model";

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

/** RevenueCat's own grants ("rc_promo_…") are no store product: nothing to price. */
const GRANTED_PREFIX = "rc_promo_";
/** A store product read on its own is in no package. */
const NO_PACKAGE = "UNKNOWN";

/**
 * Where a Plus plan can be found, most trusted first: the current
 * offering, then the other offerings (a promotion, an earlier offering),
 * then products read from the store itself (a retired plan no offering
 * sells any more). A product keeps its first place; the same product in
 * two offerings is still one plan.
 */
export function plusPackages(
	offerings: {
		all: Record<string, { availablePackages: readonly PlusPackage[] }>;
		current: { availablePackages: readonly PlusPackage[] } | null;
	} | null,
	storeProducts: readonly PlusPackage["product"][] = []
): PlusPackage[] {
	const found = new Map<string, PlusPackage>();
	const all = [
		...(offerings?.current?.availablePackages ?? []),
		...Object.values(offerings?.all ?? {}).flatMap((o) => o.availablePackages),
		...storeProducts.map((product) => ({ packageType: NO_PACKAGE, product })),
	];
	for (const pkg of all) {
		if (!found.has(pkg.product.identifier)) {
			found.set(pkg.product.identifier, pkg);
		}
	}
	return [...found.values()];
}

/**
 * The store product to read for an entitlement no offering prices, or null
 * when there is nothing to read: no entitlement, a plan already found, or
 * a grant from RevenueCat rather than a store purchase.
 */
export function unpricedProduct(
	entitlement: PlusEntitlement | null,
	packages: readonly PlusPackage[]
): string | null {
	if (
		!entitlement ||
		entitlement.productIdentifier.startsWith(GRANTED_PREFIX) ||
		packageFor(entitlement.productIdentifier, packages)
	) {
		return null;
	}
	return productOf(entitlement.productIdentifier);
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
 * package for the same product (see `plusPackages`), and when it renews (or
 * ends). A product none of them has (a grant, a plan the store no longer
 * knows) has neither. Null without an entitlement.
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
	| ({ kind: "free"; title: string; line: string } & Waiting)
	| ({
			kind: "plus";
			title: string;
			price: string | null;
			renewal: string | null;
	  } & Waiting);

/**
 * The Xolace+ section: a free user's way to the paywall; a Plus user's
 * plan, price and renewal (or end) date; either's gifted months waiting
 * (#1029). Neutral while Plus status loads: nothing locked, nothing offered.
 */
export function planView(
	plus: PlusStatus,
	plan: PlusPlan | null,
	waiting = 0
): PlanView {
	if (plus === "loading") {
		return { kind: "loading" };
	}
	if (plus === "free") {
		return { kind: "free", ...C.plan.free, ...waitingOf(waiting, plus, plan) };
	}
	const period = plan?.period ?? null;
	let price = plan?.price ?? null;
	if (price && period) {
		price = C.plan.price[period](price);
	}
	let renewal: string | null = null;
	if (plan?.renewsOn) {
		const day = formatLocalDate(plan.renewsOn, "full");
		renewal = plan.willRenew ? C.plan.renews(day) : C.plan.ends(day);
	}
	return {
		kind: "plus",
		price,
		renewal,
		title: period ? C.plan[period] : C.plan.plus,
		...waitingOf(waiting, plus, plan),
	};
}
