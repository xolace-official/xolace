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

	it("never says a kit's piece is only theirs to hear", () => {
		expect(pieceTrack(SONG, true)).toMatchObject({
			attribution: "From one of your kits",
			label: "The maker's piece",
		});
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
});

describe("pieceStatus", () => {
	it.each([
		[
			"gone when it isn't the maker's, or isn't ready",
			null,
			undefined,
			false,
			"gone",
		],
		["ready with a link", SONG, { url: "u" }, false, "ready"],
	] as const)("is %s", (_, piece, link, error, status) => {
		expect(pieceStatus({ error, link, piece })).toBe(status);
	});
});
