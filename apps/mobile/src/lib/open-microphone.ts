import type { OpenScreens } from "@/lib/sheets-on-tap";

const MICROPHONE = /^(talk|voice-vent)$/;

/**
 * Whether Talk or Vent is open, in front or beneath what is: both go on listening under what they
 * open, crisis help too. What a screen reader says then is heard by the microphone.
 */
export const isMicrophoneOpen = (screens: OpenScreens | undefined): boolean =>
	screens?.routes.some(
		({ name, state }) => MICROPHONE.test(name) || isMicrophoneOpen(state)
	) ?? false;
