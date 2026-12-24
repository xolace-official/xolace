import { describe, expect, it, vi } from "vitest";
import { routeOf, trackHelpOpened } from "./feedback-analytics";

const fake = () => ({ capture: vi.fn() });

describe("routeOf (#1067)", () => {
	it("swaps ids and gift codes for [id]", () => {
		expect(routeOf("/xolacer/kh7fa05dsn1xzes3m57hkcny1h83wv6j")).toBe(
			"/xolacer/[id]"
		);
		expect(routeOf("/gift/K7QX-29PM")).toBe("/gift/[id]");
		expect(routeOf("/letters/read/42")).toBe("/letters/read/[id]");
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
});
