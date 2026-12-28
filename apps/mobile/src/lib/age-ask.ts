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
