import type { PackForSale } from "@/features/purchases/credit-packs";
import type { PackSurface } from "@/features/purchases/pack-purchase";
import {
	isBusy,
	isBuying,
	type PackPurchase,
	type PackStatus,
	packStatus,
} from "@/features/purchases/pack-purchase-model";
import type { PlusStatus } from "@/features/purchases/plus-status";
import type { PaywallSurface } from "@/features/purchases/use-paywall";
import { TALK_COPY } from "../copy";

/** One way to more talk time: Plus, or a credit pack (#968). */
export interface MoreTalkOffer {
	cta: string;
	/** "plus", or the pack's product id. */
	id: string;
	kind: "plus" | "pack";
	line: string;
	/** The pack whose store sheet is up. */
	pending: boolean;
	title: string;
}

export interface MoreTalkTime {
	/** A purchase under way: no offer can be tapped. */
	busy: boolean;
	/** The close button: "Not now" beside an offer, "OK" with none, "Done" once it arrived. */
	done: string;
	/** "Buy for someone else" while packs are for sale (#1028): opens the give screen. Not a gift offer. */
	giftLink: string | null;
	offers: readonly MoreTalkOffer[];
	/** After the store said bought; never reads as an error. */
	status: PackStatus | null;
	sub: string;
	title: string;
}

/** What the sheet was opened for: a talk, or a piece short of credits (#1002). */
export type MoreFor = "talk" | "piece";

/**
 * Everything that differs by what the sheet was opened for: its words, a
 * pack's title and line, the unit a bought pack arrives in, and the paywall
 * surface its Plus offer opens.
 */
export const MORE_FOR = {
	piece: {
		copy: TALK_COPY.moreCredits,
		pack: (p: PackForSale) => ({
			line: TALK_COPY.moreCredits.pack.line,
			title: TALK_COPY.moreCredits.pack.title(p.credits),
		}),
		/** The pack purchase events say a piece sold it (#1011). */
		packSurface: "piece_composer",
		surface: "piece_short",
		unit: "credits",
	},
	talk: {
		copy: TALK_COPY.more,
		pack: (p: PackForSale) => ({
			line: TALK_COPY.more.pack.line(p.credits),
			title: TALK_COPY.more.pack.title(p.minutes),
		}),
		packSurface: undefined,
		surface: "more_talk_time",
		unit: "minutes",
	},
} as const satisfies Record<
	MoreFor,
	{
		copy: unknown;
		pack: (p: PackForSale) => { line: string; title: string };
		packSurface: PackSurface | undefined;
		surface: PaywallSurface;
		unit: "minutes" | "credits";
	}
>;

/**
 * What the "More talk time" sheet shows someone out of credits: a free
 * user Plus first, then the credit packs (#968); a Plus user the packs
 * only; nothing while Plus is unknown. Once a pack is bought, only how it's
 * going: processing, arrived, or on its way. Opened for a piece (#1002) it
 * says the same in credits.
 */
export function moreTalkTime({
	for: sheetFor = "talk",
	plus,
	packs,
	purchase,
}: {
	for?: MoreFor;
	plus: PlusStatus;
	packs: readonly PackForSale[];
	purchase: PackPurchase;
}): MoreTalkTime {
	const opened = MORE_FOR[sheetFor];
	const more = opened.copy;
	const status = packStatus(purchase, packs, opened.unit);
	const pending = (id: string) => isBuying(purchase, id);
	const forSale: MoreTalkOffer[] =
		plus === "loading"
			? []
			: packs.map((p) => ({
					cta: p.price,
					id: p.id,
					kind: "pack",
					pending: pending(p.id),
					...opened.pack(p),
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
	const { dismiss, done: finished, ok } = TALK_COPY.more;
	let done: string = offers.length > 0 ? dismiss : ok;
	if (status?.step === "arrived") {
		done = finished;
	}
	return {
		busy: isBusy(purchase),
		done,
		giftLink: !status && forSale.length > 0 ? TALK_COPY.more.giftLink : null,
		offers,
		status,
		sub,
		title: more.title,
	};
}
