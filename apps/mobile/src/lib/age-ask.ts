import { create } from "zustand";
import { convexErrorCode } from "@/lib/convex-error-code";

export type AgeAskSurface = "letters" | "kit_submission" | "xolacer_chat";

export interface AgeAsk {
	error: unknown;
	retry: () => void;
	surface: AgeAskSurface;
}

export const useAgeAsk = create<{ ask: AgeAsk | null }>(() => ({ ask: null }));

/** Refused for want of a birth date, or for the one they gave. */
export const isAgeRefusal = (error: unknown): boolean => {
	const code = convexErrorCode(error);
	return code === "age_required" || code === "age_restricted";
};

export function askAge(ask: AgeAsk): void {
	useAgeAsk.setState({ ask });
}

export function ageAskTaken(): void {
	useAgeAsk.setState({ ask: null });
}

/** What a screen's `useNavigation` tells of it. */
interface Screen {
	addListener: (event: "focus", then: () => void) => () => void;
	isFocused: () => boolean;
}

/**
 * Runs it once this screen is in front: for a `retry` that navigates, or a sheet that closes when
 * its answer is in. The birth date sheet can be gone for whoever closed it and still be leaving
 * here, for longer than a fast answer takes. A tapped notification can have opened a screen over
 * the sheet, which going back would close, or have closed the sheet: then this never runs.
 */
export function onceInFront(screen: Screen, run: () => void): void {
	if (screen.isFocused()) {
		run();
		return;
	}
	const stop = screen.addListener("focus", () => {
		stop();
		run();
	});
}
