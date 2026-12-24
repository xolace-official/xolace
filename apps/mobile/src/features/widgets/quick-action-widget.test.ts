import { describe, expect, it } from "vitest";
import { neutralPayload } from "@/lib/widgets/payload";
import {
	initialQuickActionPayload,
	QUICK_ACTION_PAYLOAD_KEYS,
	QUICK_ACTION_TILE_KEYS,
	quickActionPayloadFrom,
} from "@/lib/widgets/quick-action-payload";
import { QUICK_ACTION_WIDGET_CONFIGURATION } from "@/lib/widgets/widget-configuration";

const { parameters } = QUICK_ACTION_WIDGET_CONFIGURATION;

describe("the quick-action widget", () => {
	it("never renames its setting or a value placed widgets have stored", () => {
		// Only append: a placed widget refers to these by name.
		expect(Object.keys(parameters)).toEqual(["action"]);
		expect(parameters.action.values.map((option) => option.value)).toEqual([
			"talk",
			"vent",
			"sit",
			"checkIn",
		]);
		expect(parameters.action.default).toBe("talk");
	});

	it("allows only an action's words and link, never anything about the user", () => {
		expect([...QUICK_ACTION_PAYLOAD_KEYS].sort()).toEqual([
			"actions",
			"artDirectory",
		]);
		expect([...QUICK_ACTION_TILE_KEYS].sort()).toEqual([
			"label",
			"line",
			"url",
		]);
		const payload = initialQuickActionPayload();
		expect(Object.keys(payload).sort()).toEqual(
			[...QUICK_ACTION_PAYLOAD_KEYS].sort()
		);
		for (const tile of Object.values(payload.actions)) {
			expect(Object.keys(tile).sort()).toEqual(
				[...QUICK_ACTION_TILE_KEYS].sort()
			);
		}
	});

	it("only opens the app while signed out", () => {
		const { actions } = quickActionPayloadFrom(neutralPayload().quickActions);
		for (const tile of Object.values(actions)) {
			expect(tile.url).toBe("xolace://?from=widget");
		}
	});
});
