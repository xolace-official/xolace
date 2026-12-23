import { describe, expect, it, vi } from "vitest";
import {
	allowlisted,
	KIT_CLIENT_EVENT_KEYS,
	trackKitLinkShared,
	trackKitPageOpened,
	trackKitSuggestionsSwitched,
} from "./kit-analytics";

describe("kit analytics: only coarse properties leave the app (#1223)", () => {
	it("sends a page open with from, source and maker type only", () => {
		const posthog = { capture: vi.fn() };
		trackKitPageOpened(posthog, {
			from: "shelf",
			kitSource: "shelf",
			makerType: "team",
		});
		expect(posthog.capture).toHaveBeenCalledWith("kit_page_opened", {
			from: "shelf",
			kit_source: "shelf",
			maker_type: "team",
		});
	});

	it("sends a share with whose kit and what kind only, never the link", () => {
		const posthog = { capture: vi.fn() };
		trackKitLinkShared(posthog, {
			kitSource: "link_only",
			ownKit: true,
			url: "https://app.xolaceinc.com/kit/k3x9",
		} as Parameters<typeof trackKitLinkShared>[1]);
		expect(posthog.capture).toHaveBeenCalledWith("kit_link_shared", {
			kit_source: "link_only",
			own_kit: true,
		});
	});

	it("sends the suggestions switch once the plan is known, never guessing free", () => {
		const posthog = { capture: vi.fn() };
		const off = { on: false, scope: "one_kit" } as const;
		trackKitSuggestionsSwitched(posthog, { ...off, plan: "loading" });
		expect(posthog.capture).not.toHaveBeenCalled();
		trackKitSuggestionsSwitched(posthog, { ...off, plan: "plus" });
		expect(posthog.capture).toHaveBeenCalledWith("kit_suggestions_switched", {
			on: false,
			plan: "plus",
			scope: "one_kit",
		});
	});

	it("drops a kit id, need or name, however it got there", () => {
		const sneaked = {
			from: "link",
			kit_source: "link_only",
			kitId: "k1",
			maker_type: "user",
			name: "Exam night",
			need: "exams",
		} as unknown as Parameters<typeof allowlisted<"kit_page_opened">>[1];
		expect(allowlisted("kit_page_opened", sneaked)).toEqual({
			from: "link",
			kit_source: "link_only",
			maker_type: "user",
		});
	});

	it("never allows a key for a kit, need, item, maker or note", () => {
		const banned = new Set([
			"kitId",
			"shareId",
			"url",
			"need",
			"item",
			"name",
			"maker",
			"note",
		]);
		for (const keys of Object.values(KIT_CLIENT_EVENT_KEYS)) {
			for (const key of keys) {
				expect(banned.has(key)).toBe(false);
			}
		}
	});

	it("a failed capture never throws into the screen", () => {
		const posthog = {
			capture: vi.fn(() => {
				throw new Error("offline");
			}),
		};
		const quiet = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		expect(() =>
			trackKitPageOpened(posthog, {
				from: "shelf",
				kitSource: "shelf",
				makerType: "xolacer",
			})
		).not.toThrow();
		quiet.mockRestore();
	});
});
