import { describe, expect, it, vi } from "vitest";
import {
	allowlisted,
	PIECE_CLIENT_EVENT_KEYS,
	trackShortShown,
} from "./piece-analytics";

const recorder = () => ({ capture: vi.fn() });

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

describe("the track functions", () => {
	it("say how short, coarsely, never the balance itself", () => {
		const posthog = recorder();
		trackShortShown(posthog, {
			entry: "make_again",
			lengthS: 120,
			plan: "free",
			price: 200,
			total: 37,
		});
		expect(posthog.capture).toHaveBeenCalledWith("piece_short_shown", {
			entry: "make_again",
			length_s: 120,
			plan: "free",
			price: 200,
			short_by: "up_to_300",
		});
	});
});
