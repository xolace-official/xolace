import { describe, expect, it } from "vitest";
import {
	widgetRowValue,
	widgetSetupView,
} from "@/features/settings/widget/widget-setup-model";

describe("widgetRowValue", () => {
	it("says so once a widget is placed, else nothing", () => {
		expect(widgetRowValue(true)).toBe("On your screen");
		expect(widgetRowValue(false)).toBeUndefined();
		expect(widgetRowValue(undefined)).toBeUndefined();
	});
});

describe("widgetSetupView", () => {
	it("iOS: never the button, always both sets of steps and the pinned note", () => {
		const view = widgetSetupView({
			canPin: true,
			placed: false,
			platform: "ios",
		});
		expect(view.pin).toBe(false);
		expect(view.groups.map((g) => g.id)).toEqual(["home", "lock"]);
		expect(view.groups[0]?.steps[2]).toBe("Search for Xolace");
		expect(view.pinnedNote).toContain("Edit Widget");
		expect(view.placed).toBeNull();
	});

	it("iOS 16: says the widget needs iOS 17, with no steps, button or placed line", () => {
		const view = widgetSetupView({
			canPin: false,
			placed: true,
			platform: "ios",
			supported: false,
		});
		expect(view.unsupported?.title).toContain("iOS 17");
		expect(view.groups).toEqual([]);
		expect(view.pin).toBe(false);
		expect(view.pinnedNote).toBeNull();
		expect(view.placed).toBeNull();
	});

	it("Android with the launcher's sheet: the button, with the steps under it", () => {
		const view = widgetSetupView({
			canPin: true,
			placed: undefined,
			platform: "android",
		});
		expect(view.pin).toBe(true);
		expect(view.groups).toHaveLength(1);
		expect(view.groups[0]?.title).toBe("Or add it yourself");
		expect(view.pinnedNote).toBeNull();
	});

	it("Android without it (or an old binary): only the steps", () => {
		const view = widgetSetupView({
			canPin: false,
			placed: false,
			platform: "android",
		});
		expect(view.pin).toBe(false);
		expect(view.groups[0]?.title).toBe("On your home screen");
	});

	it("placed: says it's there and keeps the way to add another", () => {
		const ios = widgetSetupView({
			canPin: false,
			placed: true,
			platform: "ios",
		});
		expect(ios.placed).toEqual({
			sub: "Follow the steps again to add another size.",
			title: "Your widget is on your screen",
		});
		expect(ios.groups).toHaveLength(2);
		const android = widgetSetupView({
			canPin: true,
			placed: true,
			platform: "android",
		});
		expect(android.placed?.sub).toBe("Add another anytime.");
		expect(android.pin).toBe(true);
	});

	it("while the device hasn't answered: nothing about a placed widget", () => {
		expect(
			widgetSetupView({ canPin: false, placed: undefined, platform: "ios" })
				.placed
		).toBeNull();
	});
});
