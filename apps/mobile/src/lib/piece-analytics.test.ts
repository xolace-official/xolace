import { describe, expect, it } from "vitest";
import { allowlisted, PIECE_CLIENT_EVENT_KEYS } from "./piece-analytics";

describe("allowlisted: only an event's own keys leave the app (#1011)", () => {
	it("drops a key the event doesn't allow, however it got there", () => {
		const sneaked = {
			description: "my words",
			first_play: true,
			pieceId: "p1",
			surface: "thread",
		} as unknown as Parameters<typeof allowlisted<"piece_played">>[1];
		expect(allowlisted("piece_played", sneaked)).toEqual({
			first_play: true,
			pieceId: "p1",
			surface: "thread",
		});
	});

	it("never allows a key for words, a title or a session", () => {
		const banned = new Set([
			"description",
			"lyrics",
			// `plan` is free or Plus; a section plan's text never goes.
			"sections",
			"sessionId",
			"text",
			"title",
		]);
		for (const keys of Object.values(PIECE_CLIENT_EVENT_KEYS)) {
			for (const key of keys) {
				expect(banned.has(key)).toBe(false);
			}
		}
	});
});
