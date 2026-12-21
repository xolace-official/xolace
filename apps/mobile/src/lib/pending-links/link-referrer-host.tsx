import { getInstallReferrerAsync } from "expo-application";
import { useEffect } from "react";
import { Platform } from "react-native";
import type { LinkKind } from "./pending-link-model";
import { keepReferrerLink, referrerUnread } from "./pending-links";

/**
 * Reads Play's install referrer once per install (Android), for whichever
 * link kind it carries: `gift_<code>` from a gift page. One read for every
 * kind; until it's read, `PendingLinksOpener` holds back every kind with no
 * newer link or typed value of its own (Android).
 */
export function LinkReferrerHost({ kinds }: { kinds: readonly LinkKind[] }) {
	// biome-ignore lint/plugin/no-unreasoned-effect: reads Android's Play install referrer for a pending link, once.
	useEffect(() => {
		if (Platform.OS !== "android" || !referrerUnread()) {
			return;
		}
		const read = async () => {
			try {
				keepReferrerLink(kinds, await getInstallReferrerAsync());
			} catch {
				// No Play Store (an emulator, a sideload): no referrer to wait for.
				keepReferrerLink(kinds, null);
			}
		};
		read();
	}, [kinds]);

	return null;
}
