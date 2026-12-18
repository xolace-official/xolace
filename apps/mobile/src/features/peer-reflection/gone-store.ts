import { create } from "zustand";
import type { Gone } from "./peer-reflection-model";

interface State {
	clear: () => void;
	gone: Readonly<Record<string, Gone>>;
	leave: (id: string, why: Gone) => void;
}

export const useGoneStore = create<State>()((set) => ({
	clear: () => set({ gone: {} }),
	gone: {},
	leave: (id, why) => set((s) => ({ gone: { ...s.gone, [id]: why } })),
}));
