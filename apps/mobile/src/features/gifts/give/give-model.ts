import type { api } from "@xolace/backend/api";
import { GIFT_NOTE_MAX_CHARS, giftProductOf } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import type {
	PurchasesOfferings,
	PurchasesPackage,
} from "react-native-purchases";
import { GIFTS_COPY } from "../copy";
import { type GiftPurchase, isBusy } from "./gift-purchase-model";

const C = GIFTS_COPY.give;

/** The RevenueCat offering that sells gifts, apart from packs' and Plus's (#1024). */
const GIFTS_OFFERING = "gifts";

/** A gift as the server lists it for its giver (`gifts.give.given`). */
export type GivenGift = FunctionReturnType<typeof api.gifts.give.given>[number];

/**
 * A gift for sale, credits or a month of Xolace+ (#1028), with the store's
 * localized price.
 */
export type GiftOffer = GiftShown & { pkg: PurchasesPackage };

/** A gift for sale as the screen shows it, without the store's package. */
type GiftShown = { id: string; price: string } & (
	| { kind: "credits"; credits: number }
	| { kind: "plus_month" }
);

/** Credit gifts smallest first, then the month of Xolace+. */
const order = (offer: GiftShown) =>
	offer.kind === "credits" ? offer.credits : Number.POSITIVE_INFINITY;

/**
 * The gifts the `gifts` offering sells: credits smallest first, then a
 * month of Xolace+. Empty until that offering exists: the section then
 * doesn't show. Only the server's catalogue is offered (`GIFT_PRODUCTS`),
 * so nothing it wouldn't record can be bought.
 */
export function giftOffersFrom(
	offerings: PurchasesOfferings | null
): GiftOffer[] {
	const packages = offerings?.all[GIFTS_OFFERING]?.availablePackages ?? [];
	return packages
		.flatMap((pkg) => {
			const id = pkg.product.identifier;
			const product = giftProductOf(id);
			return product
				? [{ ...product, id, pkg, price: pkg.product.priceString }]
				: [];
		})
		.sort((a, b) => order(a) - order(b));
}

export interface OffersView {
	/** A purchase under way: no gift can be bought. */
	busy: boolean;
	/** Names the month of Xolace+ only while one is for sale. */
	footnote: string;
	offers: readonly { id: string; title: string; line: string; price: string }[];
}

/**
 * Each size for sale, with "Checking…" in place of the price while its
 * name and note are checked (`checking`, #1026) and "Buying…" while its
 * store sheet is up. None can be bought while the last gift is still to be
 * signed (`signing`): its signing would clear the next one's words. Null
 * when none is for sale.
 */
export function offersView(
	offers: readonly GiftShown[],
	purchase: GiftPurchase,
	checking: string | null = null,
	signing = false
): OffersView | null {
	if (offers.length === 0) {
		return null;
	}
	const buying = (id: string) =>
		purchase.step === "buying" && purchase.productId === id;
	const priceOf = (o: GiftShown) => {
		if (checking === o.id) {
			return C.sign.checking;
		}
		return buying(o.id) ? C.offers.buying : o.price;
	};
	return {
		busy: isBusy(purchase) || checking !== null || signing,
		footnote: offers.some((o) => o.kind === "plus_month")
			? C.offers.footnotePlusMonth
			: C.offers.footnote,
		offers: offers.map((o) => ({
			id: o.id,
			line:
				o.kind === "credits"
					? C.offers.line(o.credits)
					: C.offers.plusMonthLine,
			price: priceOf(o),
			title: giftTitle(o),
		})),
	};
}

export interface SignView {
	/**
	 * True while the words are being checked, the gift bought or signed:
	 * the fields can't change under a check or a signing in flight.
	 */
	locked: boolean;
	name: string;
	note: string;
	/** "120/200" once a note is typed; "" before. */
	noteCount: string;
	/** Why the name or note can't go with the gift, until either is edited. */
	refusal: string | null;
}

/** The name and note fields as typed, with the note's count and why they were refused. */
export function signView({
	locked = false,
	...typed
}: {
	name: string;
	note: string;
	refusal: string | null;
	locked?: boolean;
}): SignView {
	const { length } = typed.note.trim();
	return {
		...typed,
		locked,
		noteCount: length === 0 ? "" : C.sign.count(length, GIFT_NOTE_MAX_CHARS),
	};
}

/** How a bought gift is going, before its code shows; null otherwise. */
export function statusLine(purchase: GiftPurchase): string | null {
	if (purchase.step === "recording") {
		return C.status.recording;
	}
	return purchase.step === "on-its-way" ? C.status.onItsWay : null;
}

/** What a gift gives, as its title: "240 credits", or a month of Xolace+ (#1028). */
const giftTitle = (g: Pick<GivenGift, "kind" | "credits">) =>
	g.kind === "plus_month" ? C.what.plusMonth : C.what.credits(g.credits ?? 0);

export interface GiftCardView {
	code: string;
	id: string;
	line: string;
	link: string;
	/** The code as a screen reader should say it. */
	spokenCode: string;
	title: string;
}

/**
 * The gift the card at the top shows, with its code and link to send: the
 * one just bought once it is recorded, else one picked from "Gifts you've
 * given" (`picked`). Null while neither is in the list.
 */
export function giftCard(
	purchase: GiftPurchase,
	picked: string | null,
	given: readonly GivenGift[] | undefined,
	formatDay: (ms: number) => string
): GiftCardView | null {
	const id = purchase.step === "ready" ? purchase.giftId : picked;
	const g = given?.find((x) => x.id === id);
	if (!g) {
		return null;
	}
	// Just bought and not claimed yet: ready to give. Once claimed, it reads
	// like any gift given, with its status.
	const fresh = purchase.step === "ready" && !g.claimed;
	const status = g.claimed ? C.given.claimed : C.given.notClaimed;
	return {
		code: g.code,
		id: g.id,
		line: fresh ? C.ready.line : C.ready.past(formatDay(g.createdAt), status),
		link: g.link,
		spokenCode: C.ready.spokenCode(g.code),
		title: fresh ? C.ready.title(giftTitle(g)) : giftTitle(g),
	};
}

export interface GivenRow {
	id: string;
	/** "6 Dec 2026 · K7QX-29PM" */
	line: string;
	spoken: string;
	status: string;
	title: string;
}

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
