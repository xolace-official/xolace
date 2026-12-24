import { describe, expect, it } from "vitest";
import {
	DEFAULT_CHANNEL_ID,
	NUDGE_CHANNEL_ID,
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
	// Android turns each filename into a res/raw resource name by dropping the
	// extension; interior dots or capitals fail the build.
	it("uses filenames Android can turn into raw resource names", () => {
		for (const channel of SOUND_CHANNELS) {
			expect(channel.sound).toMatch(WAV_FILE_NAME);
		}
	});
});
