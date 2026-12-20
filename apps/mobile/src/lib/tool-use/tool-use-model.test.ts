import { describe, expect, it } from "vitest";
import {
	afterTrackStopped,
	finishes,
	keptOnReturn,
	TOOL_IN_USE_MS,
	type ToolInUse,
} from "./tool-use-model";

const OPENED: ToolInUse = {
	at: 1000,
	key: "reset",
	kind: "exercise",
	toolId: "tool_1",
};

describe("which finish marks the opened tool used", () => {
	it("is the same kind and key, within the window", () => {
		expect(finishes(OPENED, { key: "reset", kind: "exercise" }, 2000)).toBe(
			true
		);
		expect(finishes(OPENED, { kind: "exercise" }, 1000 + TOOL_IN_USE_MS)).toBe(
			true
		);
	});

	it("is never another kind, another key, too late, or nothing opened", () => {
		expect(finishes(OPENED, { key: "reset", kind: "track" }, 2000)).toBe(false);
		expect(finishes(OPENED, { key: "other", kind: "exercise" }, 2000)).toBe(
			false
		);
		expect(finishes(OPENED, { kind: "exercise" }, 1001 + TOOL_IN_USE_MS)).toBe(
			false
		);
		expect(finishes(null, { kind: "exercise" }, 2000)).toBe(false);
	});

	it("matches a keyless opening (a vent) by kind alone", () => {
		const vent: ToolInUse = { at: 0, kind: "vent", toolId: "tool_2" };
		expect(finishes(vent, { kind: "vent" }, 10)).toBe(true);
	});
});

describe("what stays in use", () => {
	const TRACK: ToolInUse = {
		at: 1000,
		key: "rain",
		kind: "track",
		toolId: "tool_2",
	};

	it("keeps a playing track's tool on return, and nothing else", () => {
		expect(keptOnReturn(TRACK)).toBe(TRACK);
		expect(keptOnReturn(OPENED)).toBeNull();
		expect(keptOnReturn(null)).toBeNull();
	});

	it("ends a track's tool when that track stops, not another", () => {
		expect(afterTrackStopped(TRACK, "rain", undefined)).toBeNull();
		expect(afterTrackStopped(TRACK, "rain", "waves")).toBeNull();
		expect(afterTrackStopped(TRACK, "waves", "rain")).toBe(TRACK);
		expect(afterTrackStopped(OPENED, "reset", undefined)).toBe(OPENED);
	});

	it("keeps a track's tool when a retry remounts the same track's player", () => {
		expect(afterTrackStopped(TRACK, "rain", "rain")).toBe(TRACK);
	});
});
