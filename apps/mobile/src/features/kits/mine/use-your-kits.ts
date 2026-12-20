import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import type { YourKitsScreenData } from "./your-kits-data";
import { yourKitsState } from "./your-kits-model";

/** "Your kits" under You: the kits they've added, newest first. */
export function useYourKits(): YourKitsScreenData {
	const mine = useQuery(api.kits.mine.list);
	return {
		actions: {
			findAKit: () => router.dismissTo("/explore"),
			openKit: (kitId) =>
				router.push({
					params: { from: "installed", kitId },
					pathname: "/kits/[kitId]",
				}),
		},
		state: yourKitsState(mine),
	};
}
