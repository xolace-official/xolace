import {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LENGTHS_S,
	type PieceLengthS,
	piecePrice,
} from "@xolace/backend/shared";
import { PIECES_COPY as C } from "./copy";

export {
	PIECE_DESCRIPTION_MAX_CHARS,
	PIECE_LENGTHS_S,
	type PieceLengthS,
	piecePrice,
};

export type PieceState = "waiting" | "making" | "ready" | "failed";

const SECONDS_PER_MINUTE = 60;
const HUE_TURN = 360;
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
	| { kind: "price"; text: string }
	| { kind: "short"; text: string };

/**
 * The price before generate, or, short of it, what's missing, the longest
 * length the balance covers and where to get credits (#982).
 */
export function priceLine(
	lengthS: number,
	total: number | undefined,
	quoted: Quote | null = null
): PriceLine {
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
		kind: "short",
		text: [
			C.short(price - total),
			shorter
				? C.orShorter(lengthLabel(shorter), priceToSend(shorter, quoted))
				: "",
			` · ${C.getCredits}`,
		].join(""),
	};
}

export type Draft = {
	description: string;
	lengthS: number;
	total: number | undefined;
	/** A piece of this maker's is waiting or being made. */
	busy: boolean;
	/** A generate tap is on its way to the server. */
	sending: boolean;
	/** The server's price for a length, when it quoted one back. */
	quoted?: Quote | null;
};

export function canMake({
	description,
	lengthS,
	total,
	busy,
	sending,
	quoted = null,
}: Draft) {
	const words = description.trim();
	return (
		words.length > 0 &&
		words.length <= PIECE_DESCRIPTION_MAX_CHARS &&
		total !== undefined &&
		priceToSend(lengthS, quoted) <= total &&
		!busy &&
		!sending
	);
}

/** A piece's cover hue, 0–359, from its id: stable, and spread between pieces (FNV-1a). */
export function coverHue(id: string): number {
	let h = 0x81_1c_9d_c5;
	for (const c of id) {
		h ^= c.charCodeAt(0);
		h = Math.imul(h, 0x01_00_01_93);
	}
	return (h >>> 0) % HUE_TURN;
}

/** The two stops of a piece's default cover. */
export function coverColors(id: string): [string, string] {
	const hue = coverHue(id);
	const next = (hue + 40) % HUE_TURN;
	return [`hsl(${hue}, 55%, 62%)`, `hsl(${next}, 50%, 40%)`];
}

export function statusLine(piece: {
	state: Exclude<PieceState, "failed">;
	lengthS: number;
}) {
	if (piece.state === "ready") {
		return `${lengthLabel(piece.lengthS)} · ${C.instrumental}`;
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
	| { outcome: "short"; price: number; total: number }
	| { outcome: "priceChanged"; price: number };

/** A price the server quoted back for one length (`priceChanged`). */
export type Quote = { lengthS: number; price: number };

/**
 * The price a tap offers: the app's own, or the server's quote on a retry at
 * that length. Offering the app's own again would only be refused again.
 */
export function priceToSend(lengthS: number, quoted: Quote | null): number {
	return quoted?.lengthS === lengthS ? quoted.price : piecePrice(lengthS);
}

/** What the composer says when a tap didn't start a piece; null when it did. */
export function notice(result: GenerateOutcome): string | null {
	switch (result.outcome) {
		case "busy":
			return C.busy;
		case "short":
			return C.short(result.price - result.total);
		case "priceChanged":
			return C.priceChanged(result.price);
		default:
			return null;
	}
}

/**
 * Whether the composer's thread keeps its newest piece in view. Opened at a
 * piece, it waits for that piece and then stays there through later layout
 * passes, until a new piece joins (`length` past `focusedAt`, the thread's
 * length once it got there) or that piece is gone.
 */
export function followsThreadEnd({
	focus,
	focusGone,
	focusedAt,
	length,
}: {
	focus?: string;
	focusGone: boolean;
	focusedAt: number | null;
	length: number;
}): boolean {
	if (!focus || focusGone) {
		return true;
	}
	return focusedAt !== null && length > focusedAt;
}

/** A failed card's line about the credits: the whole price came back (#998). */
export const releasedLine = (released: number): string => C.released(released);

/** What the composer holds: the words and the length. */
export type Words = { description: string; lengthS: number };

/**
 * "Use these words" on a failed card (#998): the card's words and length,
 * exactly, and whether to ask first because the composer holds other words.
 */
export function reuseWords(
	current: Words,
	failed: Words
): { ask: boolean; words: Words } {
	const writing = current.description.trim();
	return {
		ask: writing.length > 0 && writing !== failed.description.trim(),
		words: { description: failed.description, lengthS: failed.lengthS },
	};
}
