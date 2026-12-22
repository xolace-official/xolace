import type { api } from "@xolace/backend/api";
import type { FunctionReturnType } from "convex/server";
import type {
	KitCard,
	KitNeed,
} from "@/components/support-kit/support-kit-model";
import { KIT_SHELF } from "./copy";

export type ShelfRead = FunctionReturnType<typeof api.kits.shelf.browse>;

export interface Rail {
	key: string;
	kits: readonly KitCard[];
	title: string;
	why?: string;
}

export type ShelfState =
	| { phase: "loading" }
	/** Kits are switched off. */
	| { phase: "closed" }
	| {
			phase: "ready";
			/** The chip that's on; null is All. */
			need: string | null;
			/** That need's kits, in the team's order; undefined while they load. */
			needKits: readonly KitCard[] | undefined;
			needs: readonly KitNeed[];
			/** What All shows; a rail with no kit is left out. */
			rails: readonly Rail[];
	  };

/** The need whose chip is on. One the team has hidden since goes back to All. */
export const shownNeed = (
	read: ShelfRead | undefined,
	picked: string | null
): string | null =>
	read?.needs.some(({ slug }) => slug === picked) ? picked : null;

function railsOf(read: NonNullable<ShelfRead>): Rail[] {
	const { rails } = KIT_SHELF;
	const all: Rail[] = [
		...(read.season
			? [{ ...rails.season, ...read.season, key: "season" }]
			: []),
		{ ...rails.fromStudents, key: "students", kits: read.fromStudents },
		{
			...rails.fromXolacersAndPartners,
			key: "xolacers-partners",
			kits: read.fromXolacersAndPartners,
		},
		{ ...rails.newest, key: "newest", kits: read.newest },
	];
	return all.filter((rail) => rail.kits.length > 0);
}

export function shelfState(
	read: ShelfRead | undefined,
	need: string | null,
	/** Null when the need was hidden just now: its chip is about to go too. */
	needKits: readonly KitCard[] | null | undefined
): ShelfState {
	if (read === undefined) {
		return { phase: "loading" };
	}
	if (read === null) {
		return { phase: "closed" };
	}
	return {
		need,
		needKits: needKits ?? (needKits === null ? [] : undefined),
		needs: read.needs,
		phase: "ready",
		rails: railsOf(read),
	};
}
