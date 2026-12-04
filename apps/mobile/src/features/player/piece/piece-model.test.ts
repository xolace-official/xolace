import { describe, expect, it } from "vitest";
import { pieceStatus, pieceTrack } from "./piece-model";

const SONG = {
	_id: "k17abc",
	durationSec: 120,
	instrumental: false,
	title: "Morning, slowly",
	words: [
		{ endMs: 400, startMs: 0, word: "Morning" },
		{ endMs: 800, startMs: 450, word: "finds" },
	],
};

describe("pieceTrack", () => {
	it("says the piece is the maker's own and theirs alone", () => {
		expect(pieceTrack(SONG)).toMatchObject({
			attribution: "Made by you · Only you hear this",
			crisis: false,
			durationSec: 120,
			isMusic: true,
			label: "Your piece",
			title: "Morning, slowly",
		});
	});

	it("carries a sung piece's timed words, for the lyrics to shape at the reader's text size", () => {
		expect(pieceTrack(SONG).lyrics).toEqual(SONG.words);
	});

	it("has no lyrics for an instrumental, a song without timings, or only blank words", () => {
		const { words: _, ...untimed } = SONG;
		const blank = [{ endMs: 10, startMs: 0, word: " \n" }];
		expect(pieceTrack({ ...SONG, instrumental: true })).not.toHaveProperty(
			"lyrics"
		);
		expect(pieceTrack(untimed)).not.toHaveProperty("lyrics");
		expect(pieceTrack({ ...SONG, words: blank })).not.toHaveProperty("lyrics");
	});

	it("draws its waveform from its peaks, tinted like its card's cover", () => {
		const track = pieceTrack({ ...SONG, peaks: [0.2, 0.8] });
		expect(track.peaks).toEqual([0.2, 0.8]);
		expect(track.tint).toEqual([
			expect.stringMatching(/^hsl\(/),
			expect.stringMatching(/^hsl\(/),
		]);
		expect(pieceTrack(SONG).peaks).toBeNull();
	});
});

describe("pieceStatus", () => {
	it.each([
		[
			"loading while the piece is on its way",
			undefined,
			undefined,
			false,
			"loading",
		],
		[
			"gone when it isn't the maker's, or isn't ready",
			null,
			undefined,
			false,
			"gone",
		],
		["loading while its link is minted", SONG, undefined, false, "loading"],
		["gone when no link can be had for it", SONG, null, false, "gone"],
		["an error when the link failed", SONG, undefined, true, "error"],
		["ready with a link", SONG, { url: "u" }, false, "ready"],
	] as const)("is %s", (_, piece, link, error, status) => {
		expect(pieceStatus({ error, link, piece })).toBe(status);
	});
});
