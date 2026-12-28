import { create } from "zustand";

export type AgeAskSurface = "letters" | "kit_submission" | "xolacer_chat";

export interface AgeAsk {
	error: unknown;
	retry: () => void;
	surface: AgeAskSurface;
}

export const useAgeAsk = create<{ ask: AgeAsk | null }>(() => ({ ask: null }));

export function askAge(ask: AgeAsk): void {
	useAgeAsk.setState({ ask });
}

export function ageAskTaken(): void {
	useAgeAsk.setState({ ask: null });
}
