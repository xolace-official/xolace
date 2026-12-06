import type { Id } from "@xolace/backend/dataModel";
import type { FailedPiece, Piece, RefusedPiece } from "../pieces-data";

const MIN = 60_000;
const NOW = Date.UTC(2026, 11, 3, 12);
const PEAKS = Array.from(
	{ length: 60 },
	(_, i) => 0.3 + 0.35 * Math.sin(i / 5) ** 2 + 0.2 * Math.sin(i / 1.7) ** 2
);

const piece = (
	id: string,
	fields: Partial<Piece> & Pick<Piece, "state" | "description">
): Piece => ({
	_id: id as Id<"pieces">,
	durationMs: undefined,
	instrumental: true,
	lengthS: 60,
	origin: "make",
	peaks: undefined,
	price: 100,
	requestedAt: NOW,
	title: undefined,
	...fields,
});

const READY: Piece = piece("k17fixtureready01", {
	description: "Soft rain on a window, slow piano, late at night",
	durationMs: 60_000,
	// Not played yet (#1005): its card says "New".
	isNew: true,
	peaks: PEAKS,
	requestedAt: NOW - 30 * MIN,
	state: "ready",
	title: "Rain on the Glass",
});

const OLDER: Piece = piece("j9fixtureolder002", {
	description: "Warm morning light, acoustic guitar, unhurried",
	durationMs: 120_000,
	// Sung (#1000): its card says "With lyrics".
	instrumental: false,
	lengthS: 120,
	peaks: PEAKS.toReversed(),
	price: 200,
	requestedAt: NOW - 2 * 24 * 60 * MIN,
	state: "ready",
	title: "First Coffee",
});

const MAKING: Piece = piece("m2fixturemaking03", {
	description: "Something steady to walk to, gentle drums",
	requestedAt: NOW,
	state: "making",
});

export const WAITING: Piece = { ...MAKING, state: "waiting" };

/** Newest first, as `pieces.minePage` sends them. */
export const MADE = [READY, OLDER] as const;
export const ONE_ON_ITS_WAY = [MAKING, READY, OLDER] as const;

/** A piece that didn't come through (#998): its words, and its 200 credits back. */
export const FAILED: FailedPiece = {
	_id: "f4fixturefailed04" as Id<"pieces">,
	description: "A slow cello under city rain, with space to breathe",
	lengthS: 120,
	released: 200,
	requestedAt: NOW - 5 * MIN,
	state: "failed",
};

/** Words ElevenLabs turned away for naming a band (#999), with its suggestion. */
export const REFUSED: RefusedPiece = {
	_id: "f5fixturerefused05" as Id<"pieces">,
	description: "Something that sounds like a famous Manchester band in 1995",
	lengthS: 60,
	refusal: {
		kind: "names",
		suggestion:
			"Jangly 90s British guitar pop, warm and hazy, with a slow build",
	},
	requestedAt: NOW - 3 * MIN,
	state: "refused",
};

/** Lyrics the maker wrote (#1000). */
export const LYRICS =
	"Morning finds the window first\nLight comes in before I do\n\nI don't have to have it figured\nJust to let the day come through";

/** A sung piece that didn't come through (#1000): Use these words puts its lyrics back too. */
export const FAILED_SUNG: FailedPiece = {
	...FAILED,
	_id: "f6fixturefailsung06" as Id<"pieces">,
	description: "Warm acoustic guitar, gentle and hopeful",
	lyrics: LYRICS,
};
