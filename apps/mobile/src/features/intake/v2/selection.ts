import { Platform } from "react-native";

/**
 * iOS thins the colour behind selected words itself and takes the caret from it too. Android
 * paints it as given, over the words, so there it has to be see-through already.
 */
export const selectionColors = (ink: string, wash: string) =>
	Platform.OS === "android"
		? { cursorColor: ink, selectionColor: wash, selectionHandleColor: ink }
		: { selectionColor: ink };
