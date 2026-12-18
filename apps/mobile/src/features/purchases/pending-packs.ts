import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	outstandingAfter,
	type PendingTargets,
	pendingTargetsFrom,
} from "./pack-purchase-model";

interface PendingPacks {
	/** Keeps `target` for `userId` once a pack is bought. */
	keep: (userId: string, target: number) => void;
	/**
	 * The user's target still waiting on its credits, dropping it once
	 * granted or expired.
	 */
	outstanding: (userId: string, granted: number) => number | undefined;
	targets: PendingTargets;
}

/**
 * A bought pack's target, per signed-in user, until its credits land
 * (#974 review). Kept on the device, so a pack bought after the sheet
 * closes, or the app restarts, still waits for the earlier one. A target
 * whose credits never land expires (`PENDING_TARGET_TTL_MS`).
 */
export const usePendingPacks = create<PendingPacks>()(
	persist(
		(set, get) => ({
			keep: (userId, target) =>
				set({
					targets: {
						...get().targets,
						[userId]: { keptAt: Date.now(), target },
					},
				}),
			outstanding: (userId, granted) => {
				const left = outstandingAfter(
					get().targets[userId],
					granted,
					Date.now()
				);
				if (left === undefined && userId in get().targets) {
					const { [userId]: _done, ...rest } = get().targets;
					set({ targets: rest });
				}
				return left;
			},
			targets: {},
		}),
		{
			merge: (stored, current) => ({
				...current,
				targets: pendingTargetsFrom(stored, Date.now()),
			}),
			name: "xolace-pending-packs",
			partialize: ({ targets }) => ({ targets }),
			storage: createJSONStorage(() => zustandJSONStorage),
			version: 1,
		}
	)
);
