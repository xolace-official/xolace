import { create } from "zustand";
import type { Gone } from "./peer-reflection-model";

interface State {
	/** A hide that wasn't saved: the card is there to hide again. */
	back: (id: string) => void;
	clear: () => void;
	gone: Readonly<Record<string, Gone>>;
	leave: (id: string, why: Gone) => void;
}

export const useGoneStore = create<State>()((set) => ({
	back: (id) =>
		set(({ gone }) => ({
			gone: Object.fromEntries(
				Object.entries(gone).filter(
					([key, why]) => key !== id || why !== "hidden"
				)
			),
		})),
	clear: () => set({ gone: {} }),
	gone: {},
	leave: (id, why) => set((s) => ({ gone: { ...s.gone, [id]: why } })),
}));
