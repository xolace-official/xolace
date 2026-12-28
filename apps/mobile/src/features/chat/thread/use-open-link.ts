import type { AnnouncementLink } from "@xolace/backend/shared";
import { type Href, useRouter } from "expo-router";
import { Linking } from "react-native";
import { toast } from "@/components/shared/toast";
import { NEEDS_CONNECTION } from "@/lib/connection/use-needs-connection";
import { COPY } from "../copy";
import { pathsIn } from "../paths";

const HELP = "crisis-resources";
/** The app's tabs, and what is inside them. */
const IN_TABS = /^(?:today|explore|make|you)(?:\/|$)/;

/**
 * Opens what a link in an announcement leads to. `saved`: nobody is signed in yet, so of the app's
 * own screens only help is open.
 */
export function useOpenLink(saved: boolean) {
	const router = useRouter();
	return async (link: AnnouncementLink) => {
		if (link.kind !== "screen") {
			try {
				// No `canOpenURL` first: Android 11+ would refuse one it can open.
				await Linking.openURL(link.url);
			} catch {
				toast(COPY.announcements.link.cant);
			}
			return;
		}
		const { path } = link;
		if (path === HELP) {
			router.push(pathsIn(saved).help);
		} else if (saved) {
			toast(NEEDS_CONNECTION);
		} else if (IN_TABS.test(path)) {
			// Pushed, it would be a second set of tabs over this thread. One inside a tab that hasn't
			// been opened yet gets the tab's first screen under it, to go back to.
			router.dismissTo(`/${path}` as Href, { withAnchor: true });
		} else {
			// One inside settings gets the settings under it, for the same reason.
			router.push(`/${path}` as Href, { withAnchor: true });
		}
	};
}
