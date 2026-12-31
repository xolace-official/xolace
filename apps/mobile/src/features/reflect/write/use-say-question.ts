import { type RefObject, useEffect, useEffectEvent } from "react";
import { AccessibilityInfo, type ViewInstance } from "react-native";
import { announce } from "@/lib/announce";

/**
 * Lets a screen reader hear the question a swap put up, once. The last swap takes the
 * button away with their focus on it, so focus goes to the question, which reads it.
 */
export function useSayQuestion({
	heading,
	last,
	prompt,
	swaps,
}: {
	heading: RefObject<ViewInstance | null>;
	/** No other question is left, so the button is gone. */
	last: boolean;
	prompt: string;
	swaps: number;
}) {
	const say = useEffectEvent(() => {
		if (swaps === 0) {
			return;
		}
		if (last && heading.current) {
			AccessibilityInfo.sendAccessibilityEvent(heading.current, "focus");
		} else {
			announce(prompt, { queue: true });
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the screen reader about the new question once it is up, when it's known if the button stayed.
	// biome-ignore lint/correctness/useExhaustiveDependencies: each swap retriggers this, and nothing else does.
	useEffect(() => say(), [swaps]);
}
