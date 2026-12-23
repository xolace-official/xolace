import { api } from "@xolace/backend/api";
import { isPasteButtonAvailable } from "expo-clipboard";
import { useEffect } from "react";
import { Platform } from "react-native";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { useStableQuery } from "@/lib/convex/use-stable-query";
import {
	mayAskForLink,
	noteLinkAsked,
	noteLinkPromptDue,
	useLinkPromptDue,
} from "@/lib/pending-links/link-prompts";
import { useAppStore } from "@/store/store";
import { KIT_LINK } from "../kit-link-model";

/**
 * An iPhone that was never asked for a kit link and that none has reached. iPads
 * have the button too, but the offer is for iPhones (#1242).
 */
export const mayOfferPaste = (): boolean =>
	Platform.OS === "ios" &&
	!Platform.isPad &&
	isPasteButtonAvailable &&
	mayAskForLink(KIT_LINK);

/** Kits are on and no safeguard holds links back; undefined while it loads. */
export const useAsksForKitLink = (needed: boolean): boolean | undefined => {
	const now = useQueryNow(HOUR_MS);
	return useStableQuery(api.kits.share.asksForLink, needed ? { now } : "skip");
};

/**
 * Signed out on a fresh install (nobody has got past its opening), so whoever
 * comes in first, to a new account or their own, may have a kit's link: Paste
 * is due once they land (#1242). An older install signing back in isn't asked,
 * nor one that replays its opening: someone has landed on it (`useKitPastePrompt`).
 */
export function useKitPasteAfterSignIn() {
	// biome-ignore lint/plugin/no-unreasoned-effect: notes on the device that someone is on their way in.
	useEffect(() => {
		if (!useAppStore.getState().introSeen && mayOfferPaste()) {
			noteLinkPromptDue(KIT_LINK);
		}
	}, []);
}

/**
 * Whether the offer that's due may show now. The first landing is the only time
 * for it: landing with none due (an older install), with kits off or under a
 * safeguard closes it for good. A prompt days later would be about nothing.
 */
export function useKitPastePrompt(): boolean {
	const due = useLinkPromptDue(KIT_LINK);
	const asks = useAsksForKitLink(due);
	const over = !due || asks === false;
	// biome-ignore lint/plugin/no-unreasoned-effect: notes on the device that this landing had no offer, so no later one has.
	useEffect(() => {
		if (over && mayOfferPaste()) {
			noteLinkAsked(KIT_LINK);
		}
	}, [over]);
	return due && asks === true;
}
