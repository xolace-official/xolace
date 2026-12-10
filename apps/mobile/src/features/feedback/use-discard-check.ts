import { usePreventRemove } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";
import { FEEDBACK_COPY } from "./copy";

const D = FEEDBACK_COPY.discard;

/**
 * Closing the sheet with words in it (a swipe, the system back, a tap
 * outside) asks "Discard your feedback?" first (#1067); an empty sheet, or
 * one that just sent, closes at once.
 */
export function useDiscardCheck(holdsWords: boolean) {
	const [discarded, setDiscarded] = useState(false);
	// expo-router's hook: `repeat` lifts the guard and retries the close; a
	// plain dispatch of the action is stopped by the guard again.
	usePreventRemove(holdsWords && !discarded, ({ repeat }) => {
		Alert.alert(
			D.title,
			undefined,
			[
				{ style: "cancel", text: D.keep },
				{
					onPress: () => {
						setDiscarded(true);
						repeat();
					},
					style: "destructive",
					text: D.discard,
				},
			],
			// Android: tapping outside the alert keeps writing too.
			{ cancelable: true }
		);
	});
}
