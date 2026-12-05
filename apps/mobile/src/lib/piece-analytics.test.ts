import { describe, expect, it, vi } from "vitest";
import {
	allowlisted,
	originOf,
	PIECE_CLIENT_EVENT_KEYS,
	shortByOf,
	trackComposerOpened,
	trackPlayed,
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

	it("drops a value that isn't a string, number or boolean", () => {
		const nested = {
			order: 1,
			pathId: "path1",
			topScore: { words: "x" },
		} as unknown as Parameters<typeof allowlisted<"piece_offer_shown">>[1];
		expect(allowlisted("piece_offer_shown", nested)).toEqual({
			order: 1,
			pathId: "path1",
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
	it("send the event with its allowlisted properties", () => {
		const posthog = recorder();
		trackComposerOpened(posthog, "kindling", "plus");
		trackPlayed(posthog, {
			first_play: false,
			origin: "make_tab",
			pieceId: "p1",
			surface: "player",
		});
		expect(posthog.capture.mock.calls).toEqual([
			["piece_composer_opened", { entry: "kindling", plan: "plus" }],
			[
				"piece_played",
				{
					first_play: false,
					origin: "make_tab",
					pieceId: "p1",
					surface: "player",
				},
			],
		]);
	});

	it("leave the plan off a composer visit while it is still loading, never calling it free", () => {
		const posthog = recorder();
		trackComposerOpened(posthog, "make_tab", "loading");
		trackComposerOpened(posthog, "make_again", "free");
		expect(posthog.capture.mock.calls).toEqual([
			["piece_composer_opened", { entry: "make_tab" }],
			["piece_composer_opened", { entry: "make_again", plan: "free" }],
		]);
	});

	it("never throw when the capture does: the tap goes on", () => {
		const posthog = {
			capture: vi.fn(() => {
				throw new Error("down");
			}),
		};
		const error = vi.spyOn(console, "error").mockImplementation(() => {
			// The failure is logged, not thrown.
		});
		expect(() =>
			trackComposerOpened(posthog, "make_tab", "free")
		).not.toThrow();
		error.mockRestore();
	});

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

describe("shortByOf", () => {
	it.each([
		[1, "up_to_100"],
		[100, "up_to_100"],
		[101, "up_to_300"],
		[300, "up_to_300"],
		[301, "more"],
	])("%i missing → %s", (missing, bucket) => {
		expect(shortByOf(missing)).toBe(bucket);
	});
});

describe("originOf", () => {
	it("names a piece's origin as the server's events do", () => {
		expect(originOf("make")).toBe("make_tab");
		expect(originOf("kindling")).toBe("kindling");
		expect(originOf(undefined)).toBeUndefined();
	});
});
