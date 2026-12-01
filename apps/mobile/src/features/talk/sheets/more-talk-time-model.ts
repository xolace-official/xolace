import type { PlusStatus } from "@/features/purchases/plus-status";
import { TALK_COPY } from "../copy";
import { isBusy, type PackPurchase } from "./pack-purchase-model";

/** A credit pack as the sheet shows it; its price is the store's. */
export type SheetPack = {
	id: string;
	credits: number;
	minutes: number;
	price: string;
};

/** One way to more talk time: Plus, or a credit pack (#968). */
export type MoreTalkOffer = {
	kind: "plus" | "pack";
	/** "plus", or the pack's product id. */
	id: string;
	title: string;
	line: string;
	cta: string;
	/** The pack whose store sheet is up. */
	pending: boolean;
};

export type MoreTalkTime = {
	title: string;
	sub: string;
	offers: readonly MoreTalkOffer[];
	/** A purchase under way: no offer can be tapped. */
	busy: boolean;
	/** After the store said bought; never reads as an error. */
	status: {
		step: "processing" | "arrived" | "on-its-way";
		line: string;
	} | null;
	/** The close button: "Not now" beside an offer, "OK" with none, "Done" once it arrived. */
	done: string;
};

function statusOf(purchase: PackPurchase, packs: readonly SheetPack[]) {
	const { status } = TALK_COPY.more;
	switch (purchase.step) {
		case "processing":
			return { line: status.processing, step: purchase.step };
		case "arrived": {
			const minutes = packs.find((p) => p.id === purchase.packId)?.minutes;
			return {
				line: minutes === undefined ? status.onItsWay : status.arrived(minutes),
				step: purchase.step,
			};
		}
		case "on-its-way":
			return { line: status.onItsWay, step: purchase.step };
		default:
			return null;
	}
}

/**
 * What the "More talk time" sheet shows someone out of credits: a free
 * user Plus first, then the credit packs (#968); a Plus user the packs
 * only; nothing while Plus is unknown. Once a pack is bought, only how it's
 * going: processing, arrived, or on its way.
 */
export function moreTalkTime({
	plus,
	packs,
	purchase,
}: {
	plus: PlusStatus;
	packs: readonly SheetPack[];
	purchase: PackPurchase;
}): MoreTalkTime {
	const { more } = TALK_COPY;
	const status = statusOf(purchase, packs);
	const pending = (id: string) =>
		purchase.step === "buying" && purchase.packId === id;
	const forSale: MoreTalkOffer[] =
		plus === "loading"
			? []
			: packs.map((p) => ({
					cta: p.price,
					id: p.id,
					kind: "pack",
					line: more.pack.line(p.credits),
					pending: pending(p.id),
					title: more.pack.title(p.minutes),
				}));
	const offers: MoreTalkOffer[] = status
		? []
		: [
				...(plus === "free"
					? [
							{
								id: "plus",
								kind: "plus" as const,
								pending: false,
								...more.plus,
							},
						]
					: []),
				...forSale,
			];
	const sub =
		plus === "loading"
			? more.sub.loading
			: `${more.sub[plus]}${forSale.length > 0 ? more.subPacks : more.subEnd}`;
	let done: string = offers.length > 0 ? more.dismiss : more.ok;
	if (status?.step === "arrived") {
		done = more.done;
	}
	return {
		busy: isBusy(purchase),
		done,
		offers,
		status,
		sub,
		title: more.title,
	};
}
