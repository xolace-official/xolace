import type { PackForSale } from "@/features/purchases/credit-packs";
import {
	isBusy,
	isBuying,
	type PackPurchase,
	type PackStatus,
	packStatus,
} from "@/features/purchases/pack-purchase-model";
import type { PlusStatus } from "@/features/purchases/plus-status";
import { TALK_COPY } from "../copy";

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
	status: PackStatus | null;
	/** The close button: "Not now" beside an offer, "OK" with none, "Done" once it arrived. */
	done: string;
};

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
	packs: readonly PackForSale[];
	purchase: PackPurchase;
}): MoreTalkTime {
	const { more } = TALK_COPY;
	const status = packStatus(purchase, packs);
	const pending = (id: string) => isBuying(purchase, id);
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
