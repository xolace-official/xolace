import {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LENGTHS_S,
	PIECE_LYRICS_MAX_CHARS,
	type PieceLengthS,
	piecePrice,
} from "@xolace/backend/shared";
import type { Reach } from "@/lib/connection/connection-model";
import { PIECES_COPY as C } from "./copy";

export {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LENGTHS_S,
	PIECE_LYRICS_MAX_CHARS,
	type PieceLengthS,
	piecePrice,
};

export type PieceState = "waiting" | "making" | "ready" | "failed" | "refused";

const SECONDS_PER_MINUTE = 60;
/** The lowest a bar is drawn, so a quiet moment still shows. */
const MIN_BAR = 0.12;
/** A waveform before the piece has peaks of its own. */
const FLAT_BAR = 0.3;

/**
 * A piece is waiting or being made: generate waits for it (one at a time).
 * A failed one holds nothing up (#998).
 */
export const isBusy = (
	pieces: readonly { state: PieceState }[] | undefined
): boolean =>
	pieces?.some((p) => p.state === "waiting" || p.state === "making") ?? false;

export const lengthLabel = (lengthS: number): string =>
	C.length[lengthS as PieceLengthS] ?? `${lengthS} sec`;

export type PriceLine =
	| { kind: "loading" }
	| { kind: "unreachable"; text: string }
	| { kind: "paused"; text: string }
	| { kind: "price"; text: string }
	| {
			kind: "short";
			/** The price, still shown while generate is off. */
			price: string;
			missing: string;
			/** The longest length the balance covers, for the maker to pick. */
			shorter: { lengthS: number; text: string } | null;
			getCredits: string;
	  };

/**
 * Why generate is off while Xolace can't be reached (#1009), "offline" only
 * when the device is; null when it can be reached.
 */
function unreachableLine(reach: Reach): string | null {
	switch (reach) {
		case "offline":
			return C.offline.make;
		case "cant_reach":
			return C.offline.cantReach;
		default:
			return null;
	}
}

/**
 * The price before generate, or, short of it, what's missing, the longest
 * length the balance covers (offered, never switched to) and where to get
 * credits (#982, #1002). While Make is paused (#1003), one line instead,
 * whatever the length: never some lengths missing. While Xolace can't be
 * reached (#1009), why generate is off, before anything the last answer said.
 */
export function priceLine(
	lengthS: number,
	total: number | undefined,
	quoted: Quote | null = null,
	paused = false,
	reach: Reach = "reachable"
): PriceLine {
	const away = unreachableLine(reach);
	if (away) {
		return { kind: "unreachable", text: away };
	}
	if (paused) {
		return { kind: "paused", text: C.paused };
	}
	if (total === undefined) {
		return { kind: "loading" };
	}
	const price = priceToSend(lengthS, quoted);
	if (price <= total) {
		return { kind: "price", text: C.price(price, total) };
	}
	const shorter = [...PIECE_LENGTHS_S]
		.reverse()
		.find((s) => priceToSend(s, quoted) <= total);
	return {
		getCredits: C.getCredits,
		kind: "short",
		missing: C.short(price - total),
		price: C.price(price, total),
		shorter:
			shorter === undefined
				? null
				: {
						lengthS: shorter,
						text: C.orShorter(
							lengthLabel(shorter),
							priceToSend(shorter, quoted)
						),
					},
	};
}

export interface Draft {
	/** A piece of this maker's is waiting or being made. */
	busy: boolean;
	description: string;
	/** Draft for me is writing into the fields (#1000). */
	drafting?: boolean;
	lengthS: number;
	/** The maker's lyrics, sent only with Lyrics on (#1000). */
	lyrics?: string;
	lyricsOn?: boolean;
	/** Staff paused Make (#1003). */
	paused?: boolean;
	/** The server's price for a length, when it quoted one back. */
	quoted?: Quote | null;
	/**
	 * Whether Xolace can be reached (#1009). Convex would queue a tap made
	 * without it and send it on reconnect, so generate waits for it.
	 */
	reach?: Reach;
	/** A generate tap is on its way to the server. */
	sending: boolean;
	total: number | undefined;
}

export function canMake({
	description,
	lengthS,
	total,
	busy,
	sending,
	quoted = null,
	paused = false,
	lyrics = "",
	lyricsOn = false,
	drafting = false,
	reach = "reachable",
}: Draft) {
	const words = description.trim();
	const sung = lyrics.trim();
	return (
		words.length > 0 &&
		words.length <= PIECE_DESCRIPTION_MAX_CHARS &&
		// With Lyrics on, there are lyrics to sing (#1000).
		(!lyricsOn || (sung.length > 0 && sung.length <= PIECE_LYRICS_MAX_CHARS)) &&
		total !== undefined &&
		priceToSend(lengthS, quoted) <= total &&
		!busy &&
		!sending &&
		!drafting &&
		!paused &&
		reach === "reachable"
	);
}

/**
 * Draft for me and section drafting (#1000, #1001): free, but they need
 * Xolace, and a tap queued offline would rewrite the fields later (#1009).
 */
export const canDraft = ({
	drafting,
	reach,
}: {
	drafting: boolean;
	reach: Reach;
}): boolean => !drafting && reach === "reachable";

/** The Draft for me chip (#1000): what it's drafting while it's on its way. */
export const draftChipLabel = ({
	drafting,
	draftingLyrics,
}: {
	drafting: boolean;
	draftingLyrics: boolean;
}): string => {
	if (!drafting) {
		return C.draft.chip;
	}
	return draftingLyrics ? C.draft.draftingLyrics : C.draft.drafting;
};

export function statusLine(piece: {
	state: Exclude<PieceState, "failed" | "refused">;
	lengthS: number;
	/** Sung pieces have lyrics (#1000). */
	instrumental: boolean;
}) {
	if (piece.state === "ready") {
		return `${lengthLabel(piece.lengthS)} · ${piece.instrumental ? C.instrumental : C.withLyrics}`;
	}
	return C.status[piece.state];
}

export const clock = (seconds: number) => {
	const s = Math.floor(seconds);
	return `${Math.floor(s / SECONDS_PER_MINUTE)}:${String(s % SECONDS_PER_MINUTE).padStart(2, "0")}`;
};

/** `count` bar heights, 0–1: the loudest peak in each stretch, or an even line without peaks. */
export function waveBars(
	peaks: readonly number[] | undefined,
	count: number
): number[] {
	if (!peaks?.length) {
		return Array.from({ length: count }, () => FLAT_BAR);
	}
	return Array.from({ length: count }, (_, i) => {
		const from = Math.floor((i * peaks.length) / count);
		const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / count));
		return Math.max(MIN_BAR, ...peaks.slice(from, to));
	});
}

export type GenerateOutcome =
	| { outcome: "started" }
	| { outcome: "busy" }
	| { outcome: "limit" }
	| { outcome: "checksSpent" }
	| { outcome: "paused" }
	| { outcome: "short"; price: number; total: number }
	| { outcome: "priceChanged"; price: number }
	| { outcome: "refused" }
	| { outcome: "crisis" }
	| { outcome: "unavailable" }
	| { outcome: "stale" };

/** A price the server quoted back for one length (`priceChanged`). */
export interface Quote {
	lengthS: number;
	price: number;
}

/**
 * The price a tap offers: the app's own, or the server's quote on a retry at
 * that length. Offering the app's own again would only be refused again.
 */
export function priceToSend(lengthS: number, quoted: Quote | null): number {
	return quoted?.lengthS === lengthS ? quoted.price : piecePrice(lengthS);
}

/**
 * What the composer says when a tap didn't start a piece; null when it did,
 * or for a crisis, which the care sheet answers instead (#999).
 */
export function notice(result: GenerateOutcome): string | null {
	switch (result.outcome) {
		case "busy":
			return C.busy;
		case "limit":
			return C.limit;
		case "checksSpent":
			return C.checksSpent;
		case "paused":
			return C.paused;
		case "short":
			return C.short(result.price - result.total);
		case "priceChanged":
			return C.priceChanged(result.price);
		case "refused":
			return C.refused;
		case "unavailable":
			return C.unavailable;
		case "stale":
			return C.stale;
		default:
			return null;
	}
}

export type DraftOutcome =
	| { outcome: "drafted" }
	| { outcome: "kept" }
	| { outcome: "spent" }
	| { outcome: "refused" }
	| { outcome: "crisis" };

/**
 * What the composer says when Draft for me didn't draft (#1000); null when
 * it did, or for a crisis, which the care sheet answers instead.
 */
export function draftNotice(result: DraftOutcome): string | null {
	switch (result.outcome) {
		case "kept":
			return C.draft.kept;
		case "spent":
			return C.draft.spent;
		case "refused":
			return C.draft.refused;
		default:
			return null;
	}
}

/**
 * Whether a new piece joined the top of the composer's thread, newest
 * first, so the thread scrolls up to show it being made: its newest card
 * was asked for after the newest one before. Not on the first load, nor
 * when the newest card is cleared or deleted.
 */
export const newPieceJoined = (
	before: number | undefined,
	newest: number | undefined
): boolean => before !== undefined && newest !== undefined && newest > before;
