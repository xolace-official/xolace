import { describe, expect, it } from "vitest";
import { neutralPayload, type WidgetAction } from "@/lib/widgets/payload";
import {
	initialQuickActionPayload,
	QUICK_ACTION_PAYLOAD_KEYS,
	QUICK_ACTION_TILE_KEYS,
	quickActionPayloadFrom,
} from "@/lib/widgets/quick-action-payload";
import { QUICK_ACTION_WIDGET_CONFIGURATION } from "@/lib/widgets/widget-configuration";
import { WIDGET_COPY as C } from "./copy";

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

	it("opens each action from the gallery, marked as a widget open", () => {
		const { actions } = initialQuickActionPayload();
		expect(actions.talk).toEqual({
			label: "Talk",
			line: "Say it out loud",
			url: "xolace://talk?from=widget",
		});
		expect(actions.vent.url).toBe("xolace://voice-vent?from=widget");
		expect(actions.sit.url).toBe("xolace://sit-with-this?from=widget");
		expect(actions.checkIn.url).toBe("xolace://reflect?from=widget");
	});

	it("takes the Xolace widget's live links and keeps its own words", () => {
		const waiting = "xolace://check-in?cardId=c1&from=widget";
		const live: Record<keyof typeof C.pinned.actions, WidgetAction> = {
			checkIn: { label: C.pinned.actions.checkIn, url: waiting },
			sit: {
				label: C.pinned.actions.sit,
				url: "xolace://sit-with-this?from=widget",
			},
			talk: { label: C.pinned.actions.talk, url: "xolace://talk?from=widget" },
			vent: {
				label: C.pinned.actions.vent,
				url: "xolace://voice-vent?from=widget",
			},
		};
		const payload = quickActionPayloadFrom(live, "/group/widgets/");
		expect(payload.artDirectory).toBe("/group/widgets/");
		expect(payload.actions.checkIn).toEqual({
			label: "Check in",
			line: "How are you doing?",
			url: waiting,
		});
	});

	it("only opens the app while signed out", () => {
		const { actions } = quickActionPayloadFrom(neutralPayload().quickActions);
		for (const tile of Object.values(actions)) {
			expect(tile.url).toBe("xolace://?from=widget");
		}
	});

	it("names each action as the Xolace widget's pinned quick action does", () => {
		const { actions } = initialQuickActionPayload();
		for (const [action, label] of Object.entries(C.pinned.actions)) {
			expect(actions[action as keyof typeof actions].label).toBe(label);
		}
	});
});
