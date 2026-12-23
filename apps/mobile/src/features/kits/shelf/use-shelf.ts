import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import { useState } from "react";
import type { ShelfScreenData } from "./shelf-data";
import { shelfState, shownNeed } from "./shelf-model";

/**
 * The kits shelf (#1237): everything in the order the server gives, the team's.
 * Picking a need sends no event of its own, and its chips send no taps (`need-chips.tsx`).
 */
export function useShelf(): ShelfScreenData {
	const read = useQuery(api.kits.shelf.browse);
	const [picked, setPicked] = useState<string | null>(null);
	const need = shownNeed(read, picked);
	// Not kept while the next loads: it would show one need's kits under another.
	const needKits = useQuery(
		api.kits.shelf.forNeed,
		need === null ? "skip" : { need }
	);
	return {
		actions: {
			getHelp: () => router.push("/crisis-resources"),
			pickNeed: setPicked,
		},
		state: shelfState(read, need, needKits),
	};
}
