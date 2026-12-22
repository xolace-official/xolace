import { describe, expect, it } from "vitest";
import {
	afterSoundStopped,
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

	const PIECE: ToolInUse = { ...TRACK, key: "p1", kind: "piece" };
	const rain = { key: "rain", kind: "track" } as const;

	it("keeps a playing track's or piece's tool on return, and nothing else", () => {
		expect(keptOnReturn(TRACK)).toBe(TRACK);
		expect(keptOnReturn(PIECE)).toBe(PIECE);
		expect(keptOnReturn(OPENED)).toBeNull();
		expect(keptOnReturn(null)).toBeNull();
	});

	it("ends a sound's tool when that sound stops, not another", () => {
		expect(afterSoundStopped(TRACK, rain, undefined)).toBeNull();
		expect(afterSoundStopped(TRACK, rain, "waves")).toBeNull();
		expect(afterSoundStopped(TRACK, { ...rain, key: "waves" }, "rain")).toBe(
			TRACK
		);
		expect(
			afterSoundStopped(PIECE, { key: "p1", kind: "piece" }, undefined)
		).toBeNull();
		expect(afterSoundStopped(PIECE, rain, undefined)).toBe(PIECE);
		expect(
			afterSoundStopped(OPENED, { ...rain, key: "reset" }, undefined)
		).toBe(OPENED);
	});

	it("keeps a track's tool when a retry remounts the same track's player", () => {
		expect(afterSoundStopped(TRACK, rain, "rain")).toBe(TRACK);
	});
});
