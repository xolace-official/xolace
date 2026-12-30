import {
	router,
	useFocusEffect,
	useNavigation,
	usePreventRemove,
} from "expo-router";
import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { Alert, BackHandler } from "react-native";
import { onceInFront } from "@/lib/age-ask";
import { FEEDBACK_COPY } from "./copy";

const D = FEEDBACK_COPY.discard;
const ANDROID = process.env.EXPO_OS === "android";

/**
 * Closing the sheet with words in it asks "Discard your feedback?" first
 * (#1067); an empty sheet, or one that just sent, closes at once.
 *
 * iOS holds its native sheet open while asking (a swipe, a tap outside).
 * Android's can't be held: a swipe down or a tap outside closes it natively,
 * and blocking the close then only leaves the route behind in JS. So there
 * the system back asks, and a native close keeps the words (`onLost`) for the
 * next time this sheet opens.
 *
 * Returns what lifts the guard, for a tapped notification: it keeps the words, so nothing is asked.
 * A question already open then outlives the sheet: `onDiscard` forgets the words it kept.
 */
export function useDiscardCheck(
	holdsWords: boolean,
	{ onDiscard, onLost }: { onDiscard: () => void; onLost: () => void }
): () => void {
	const navigation = useNavigation();
	const [discarded, setDiscarded] = useState(false);
	const guarded = holdsWords && !discarded;

	const ask = (close: () => void) =>
		askToDiscard(() => {
			setDiscarded(true);
			onDiscard();
			close();
		});

	const forget = useEffectEvent(onDiscard);

	// expo-router's hook: `repeat` lifts the guard and retries the close; a
	// plain dispatch of the action is stopped by the guard again.
	usePreventRemove(!ANDROID && guarded, ({ repeat }) => ask(repeat));

	// Only while the sheet is focused: a screen opened over it (What's new)
	// keeps its own Back.
	useFocusEffect(
		// biome-ignore lint/plugin/no-manual-memo: useFocusEffect reruns its callback whenever that callback's identity changes.
		useCallback(() => {
			if (!(ANDROID && guarded)) {
				return;
			}
			const sub = BackHandler.addEventListener("hardwareBackPress", () => {
				// Discard goes back once the guard is down, on the next render.
				askToDiscard(() => {
					setDiscarded(true);
					forget();
					// Never the screen a tapped notification has put in its place.
					setTimeout(() => onceInFront(navigation, router.back), 0);
				});
				return true;
			});
			return () => sub.remove();
		}, [guarded, navigation])
	);

	// Read at unmount: whatever the sheet held when Android closed it.
	const keepIfLost = useEffectEvent(() => {
		if (ANDROID && guarded) {
			onLost();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: on unmount, keeps the words an Android native close took with the sheet.
	useEffect(() => () => keepIfLost(), []);
	return () => setDiscarded(true);
}

function askToDiscard(onDiscard: () => void) {
	Alert.alert(
		D.title,
		undefined,
		[
			{ style: "cancel", text: D.keep },
			{ onPress: onDiscard, style: "destructive", text: D.discard },
		],
		// Android: tapping outside the alert keeps writing too.
		{ cancelable: true }
	);
}
