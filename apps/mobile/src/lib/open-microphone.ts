import type { OpenScreens } from "@/lib/sheets-on-tap";

const MICROPHONE = /^(talk|voice-vent)$/;

/**
 * Whether Talk or Vent is open, in front or beneath what is. A live talk or a recording goes on
 * under what it opens, crisis help too, and its microphone hears what a screen reader says. It is
 * true with the microphone off as well: Talk's start screen, and Vent before or after a recording.
 */
export const isMicrophoneOpen = (screens: OpenScreens | undefined): boolean =>
	screens?.routes.some(
		({ name, state }) => MICROPHONE.test(name) || isMicrophoneOpen(state)
	) ?? false;
