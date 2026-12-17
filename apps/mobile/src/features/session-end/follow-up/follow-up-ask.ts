import type { Id } from "@xolace/backend/convex/_generated/dataModel";
import { create } from "zustand";

export interface FollowUpAsk {
	bucket: "mid" | "high";
	onClosed: (answer: string | null) => void;
	sessionId: Id<"sessions"> | null;
}

interface Store {
	ask: FollowUpAsk | null;
	close: (answer: string | null) => void;
	open: (ask: FollowUpAsk) => void;
}

export const useFollowUpAsk = create<Store>()((set, get) => ({
	ask: null,
	close: (answer) => {
		const { ask } = get();
		if (!ask) {
			return;
		}
		set({ ask: null });
		ask.onClosed(answer);
	},
	open: (ask) => set({ ask }),
}));
