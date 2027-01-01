import { useSpeechRecognitionEvent } from "expo-speech-recognition";
import { useSharedValue } from "react-native-reanimated";

/** How many of the latest levels are kept, newest first. */
export const VOICE_LEVELS = 18;
/** The recognizer sends -2 to 10, and anything under 0 can't be heard. */
const LOUDEST = 10;

const QUIET: readonly number[] = new Array(VOICE_LEVELS).fill(0);

/** The latest mic levels, 0 to 1, from a take started with `levels`. */
export function useVoiceLevels() {
	const levels = useSharedValue<readonly number[]>(QUIET);
	useSpeechRecognitionEvent("volumechange", ({ value }) => {
		const level = Math.min(Math.max(value / LOUDEST, 0), 1);
		levels.set([level, ...levels.get()].slice(0, VOICE_LEVELS));
	});
	return levels;
}
