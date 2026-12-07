import { describe, expect, it } from "vitest";
import { widgetSetupView } from "@/features/settings/widget/widget-setup-model";

describe("widgetSetupView", () => {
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
});
