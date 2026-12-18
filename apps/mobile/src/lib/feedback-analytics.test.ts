import { describe, expect, it, vi } from "vitest";
import {
	routeOf,
	trackFeedbackSubmitted,
	trackHelpOpened,
	trackTrayOpened,
} from "./feedback-analytics";

const fake = () => ({ capture: vi.fn() });

describe("routeOf (#1067)", () => {
	it("keeps plain route words", () => {
		expect(routeOf("/pieces/compose")).toBe("/pieces/compose");
		expect(routeOf("/you/check-in")).toBe("/you/check-in");
	});

	it("swaps ids and gift codes for [id]", () => {
		expect(routeOf("/xolacer/kh7fa05dsn1xzes3m57hkcny1h83wv6j")).toBe(
			"/xolacer/[id]"
		);
		expect(routeOf("/gift/K7QX-29PM")).toBe("/gift/[id]");
		expect(routeOf("/letters/read/42")).toBe("/letters/read/[id]");
	});

	it("drops a long unbroken word that could be an id", () => {
		expect(routeOf("/chat/abcdefghijklmnopqrstuvwxyzabcdef")).toBe(
			"/chat/[id]"
		);
	});
});

describe("feedback events (#1067)", () => {
	it("sends Help's screen without its ids", () => {
		const posthog = fake();
		trackHelpOpened(posthog, "/gift/K7QX-29PM");
		expect(posthog.capture).toHaveBeenCalledWith("feedback_help_opened", {
			from: "/gift/[id]",
		});
	});

	it("sends a submit's kind and screen, and leaves out a missing screen", () => {
		const posthog = fake();
		trackFeedbackSubmitted(posthog, "bug", "/pieces/compose");
		trackFeedbackSubmitted(posthog, "idea", undefined);
		expect(posthog.capture).toHaveBeenNthCalledWith(
			1,
			"product_feedback_submitted",
			{ from: "/pieces/compose", kind: "bug" }
		);
		expect(posthog.capture).toHaveBeenNthCalledWith(
			2,
			"product_feedback_submitted",
			{ kind: "idea" }
		);
	});

	it("never fails the tap when PostHog throws", () => {
		const posthog = {
			capture: vi.fn(() => {
				throw new Error("down");
			}),
		};
		const quiet = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		expect(() => trackTrayOpened(posthog, "/today", "shake")).not.toThrow();
		quiet.mockRestore();
	});
});
