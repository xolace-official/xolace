import type { api } from "@xolace/backend/api";
import { GIFT_PRODUCTS } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import type {
	PurchasesOfferings,
	PurchasesPackage,
} from "react-native-purchases";
import { GIFTS_COPY } from "../copy";
import type { GiftPurchase } from "./gift-purchase-model";

const C = GIFTS_COPY.give;

/** The RevenueCat offering that sells gifts, apart from packs' and Plus's (#1024). */
const GIFTS_OFFERING = "gifts";

/** A gift as the server lists it for its giver (`gifts.give.given`). */
export type GivenGift = FunctionReturnType<typeof api.gifts.give.given>[number];

/** A credit gift for sale: its credits and the store's localized price. */
export type GiftOffer = {
	id: string;
	credits: number;
	price: string;
	pkg: PurchasesPackage;
};

/**
 * The credit gifts the `gifts` offering sells, smallest first. Empty until
 * that offering exists: the section then doesn't show. Only the server's
 * catalogue is offered (`GIFT_PRODUCTS`), so nothing it wouldn't record can
 * be bought.
 */
export function giftOffersFrom(
	offerings: PurchasesOfferings | null
): GiftOffer[] {
	const packages = offerings?.all[GIFTS_OFFERING]?.availablePackages ?? [];
	return packages
		.flatMap((pkg) => {
			const id = pkg.product.identifier;
			const product = Object.hasOwn(GIFT_PRODUCTS, id)
				? GIFT_PRODUCTS[id]
				: undefined;
			return product?.kind === "credits"
				? [
						{
							credits: product.credits,
							id,
							pkg,
							price: pkg.product.priceString,
						},
					]
				: [];
		})
		.sort((a, b) => a.credits - b.credits);
}

export type OffersView = {
	offers: readonly { id: string; title: string; line: string; price: string }[];
	/** A purchase under way: no gift can be bought. */
	busy: boolean;
};

/** Each size for sale, with "Buying…" in place of the price while its store sheet is up. Null when none is for sale. */
export function offersView(
	offers: readonly Omit<GiftOffer, "pkg">[],
	purchase: GiftPurchase
): OffersView | null {
	if (offers.length === 0) {
		return null;
	}
	const buying = (id: string) =>
		purchase.step === "buying" && purchase.productId === id;
	return {
		busy: purchase.step === "buying" || purchase.step === "recording",
		offers: offers.map((o) => ({
			id: o.id,
			line: C.offers.line(o.credits),
			price: buying(o.id) ? C.offers.buying : o.price,
			title: C.offers.offer(o.credits),
		})),
	};
}

/** How a bought gift is going, before its code shows; null otherwise. */
export function statusLine(purchase: GiftPurchase): string | null {
	if (purchase.step === "recording") {
		return C.status.recording;
	}
	return purchase.step === "on-its-way" ? C.status.onItsWay : null;
}

/** What a gift gives, as its title: "240 credits". */
const giftTitle = (g: GivenGift) => C.offers.offer(g.credits ?? 0);

export type ReadyView = {
	id: string;
	title: string;
	line: string;
	code: string;
	link: string;
};

/** The gift just bought, once it is recorded: its code and link to send. */
export function readyView(
	purchase: GiftPurchase,
	given: readonly GivenGift[] | undefined
): ReadyView | null {
	if (purchase.step !== "ready") {
		return null;
	}
	const g = given?.find((x) => x.id === purchase.giftId);
	return g
		? {
				code: g.code,
				id: g.id,
				line: C.ready.line,
				link: g.link,
				title: C.ready.title(g.credits ?? 0),
			}
		: null;
}

export type GivenRow = {
	id: string;
	title: string;
	/** "6 Dec 2026 · K7QX-29PM" */
	line: string;
	status: string;
	spoken: string;
};

/** "Gifts you've given", newest first as the server lists them. */
export function givenView(
	gifts: readonly GivenGift[],
	formatDay: (ms: number) => string
): GivenRow[] {
	return gifts.map((g) => {
		const title = giftTitle(g);
		const day = formatDay(g.createdAt);
		const status = g.claimed ? C.given.claimed : C.given.notClaimed;
		return {
			id: g.id,
			line: C.given.line(day, g.code),
			spoken: C.given.spoken(title, day, g.code, status),
			status,
			title,
		};
	});
}
