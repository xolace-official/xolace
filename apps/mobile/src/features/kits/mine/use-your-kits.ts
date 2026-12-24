import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { router } from "expo-router";
import { useEffect } from "react";
import { DAY_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import { playSoftPress } from "@/lib/haptics";
import { forgetContacts, useReachOutMemory } from "../items/reach-out-memory";
import { useKitNotices } from "./use-kit-notices";
import type { YourKitsScreenData } from "./your-kits-data";
import { contactsToSweep, yourKitsState } from "./your-kits-model";

/**
 * "Your kits" under You: the offer to make one, notes on their kits others
 * remixed, the kits they made and the ones they've added, newest first. Once it loads,
 * this phone drops contacts it kept for kits no longer in it (#1236).
 */
export function useYourKits(): YourKitsScreenData {
	const mine = useQuery(api.kits.mine.list);
	const made = useQuery(api.kits.mine.made);
	const offer = useStableQuery(api.kits.make.offer, {
		now: useQueryNow(DAY_MS),
	});
	const { numbers, remixed, reviewed } = useKitNotices();
	const contacts = useReachOutMemory((s) => s.contacts);

	// biome-ignore lint/plugin/no-unreasoned-effect: drops this phone's contacts for kits the server no longer lists (removed with no reply, on another phone, or taken down), so a third party's details don't outlive their kit.
	useEffect(() => {
		forgetContacts(contactsToSweep(mine, contacts));
	}, [contacts, mine]);
	return {
		actions: {
			findAKit: () =>
				router.push({ params: { from: "yours" }, pathname: "/kits/shelf" }),
			makeAKit: () => {
				playSoftPress();
				router.push({ params: { prompted: "1" }, pathname: "/kits/make" });
			},
			makeFromScratch: () => {
				playSoftPress();
				router.push({ params: { from: "scratch" }, pathname: "/kits/make" });
			},
			openKit: (kitId) =>
				router.push({
					params: { from: "installed", kitId },
					pathname: "/kits/[kitId]",
				}),
			openUpdate: (installId) => {
				playSoftPress();
				router.push({ params: { installId }, pathname: "/kits/update" });
			},
		},
		numbers,
		remixed,
		reviewed,
		state: yourKitsState(mine, made, offer),
	};
}
