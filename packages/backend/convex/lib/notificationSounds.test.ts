import { describe, expect, it } from "vitest";
import {
	DEFAULT_CHANNEL_ID,
	MESSAGE_SOUND,
	NUDGE_CHANNEL_ID,
	NUDGE_SOUND,
	REACH_SOUND,
	SOUND_CHANNELS,
} from "./notificationSounds";

const WAV_FILE_NAME = /^[a-z][a-z0-9_]*\.wav$/;

describe("nudge sound", () => {
	// The whole reason nudges moved off `default`: that channel exists without a
	// sound on every device already running the app, and a channel's sound can
	// never be changed.
	it("never routes nudges onto the pre-existing default channel", () => {
		expect(NUDGE_CHANNEL_ID).not.toBe(DEFAULT_CHANNEL_ID);
	});
});

describe("SOUND_CHANNELS", () => {
	it("creates a channel for every sound the server sends", () => {
		const declared = SOUND_CHANNELS.map((c) => c.sound).sort();
		expect(declared).toEqual([MESSAGE_SOUND, NUDGE_SOUND, REACH_SOUND].sort());
	});

	// Android turns each filename into a res/raw resource name by dropping the
	// extension; interior dots or capitals fail the build.
	it("uses filenames Android can turn into raw resource names", () => {
		for (const channel of SOUND_CHANNELS) {
			expect(channel.sound).toMatch(WAV_FILE_NAME);
		}
	});
});
