import { describe, expect, it } from "vitest";
import {
	DEFAULT_CHANNEL_ID,
	MESSAGE_SOUND,
	NUDGE_CHANNEL_ID,
	NUDGE_SOUND,
	REACH_SOUND,
	SOUND_CHANNELS,
} from "./notificationSounds";

describe("nudge sound", () => {
	// The whole reason nudges moved off `default`: that channel exists without a
	// sound on every device already running the app, and a channel's sound can
	// never be changed. Reusing the id would give the new sound to fresh installs
	// only, and the regression would be invisible in code review.
	it("never routes nudges onto the pre-existing default channel", () => {
		expect(NUDGE_CHANNEL_ID).not.toBe(DEFAULT_CHANNEL_ID);
	});
});

describe("SOUND_CHANNELS", () => {
	// A channel the server names but the client never creates falls back to the
	// stock sound silently, so every sound in use must appear here exactly once.
	it("creates a channel for every sound the server sends", () => {
		const declared = SOUND_CHANNELS.map((c) => c.sound).sort();
		expect(declared).toEqual([MESSAGE_SOUND, NUDGE_SOUND, REACH_SOUND].sort());
	});

	it("has no duplicate ids and never redefines the default channel", () => {
		const ids = SOUND_CHANNELS.map((c) => c.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids).not.toContain(DEFAULT_CHANNEL_ID);
	});

	// Android turns each filename into a res/raw resource name by dropping the
	// extension; interior dots or capitals fail the build, which is why
	// nudge.tight.wav could never have shipped under that name.
	it("uses filenames Android can turn into raw resource names", () => {
		for (const channel of SOUND_CHANNELS) {
			expect(channel.sound).toMatch(/^[a-z][a-z0-9_]*\.wav$/);
		}
	});
});
