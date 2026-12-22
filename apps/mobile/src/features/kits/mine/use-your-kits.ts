import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import { useEffect } from "react";
import { forgetContacts, useReachOutMemory } from "../items/reach-out-memory";
import type { YourKitsScreenData } from "./your-kits-data";
import { contactsToSweep, yourKitsState } from "./your-kits-model";

/**
 * "Your kits" under You: the kits they've added, newest first. Once it loads,
 * this phone drops contacts it kept for kits no longer in it (#1236).
 */
export function useYourKits(): YourKitsScreenData {
	const mine = useQuery(api.kits.mine.list);
	const contacts = useReachOutMemory((s) => s.contacts);

	// biome-ignore lint/plugin/no-unreasoned-effect: drops this phone's contacts for kits the server no longer lists (removed with no reply, on another phone, or taken down), so a third party's details don't outlive their kit.
	useEffect(() => {
		forgetContacts(contactsToSweep(mine, contacts));
	}, [contacts, mine]);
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
