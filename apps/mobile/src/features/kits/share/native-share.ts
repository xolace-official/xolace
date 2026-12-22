import type { PostHog } from "posthog-react-native";
import { Share } from "react-native";
import { type KitSource, trackKitLinkShared } from "@/lib/kit-analytics";

/**
 * The phone's own share sheet with the link and nothing else (#1194): no kit
 * name, need or maker beside it. Sends `kit_link_shared` once it's passed on.
 */
export async function shareLink(
	posthog: Pick<PostHog, "capture">,
	{ kitSource, url }: { kitSource: KitSource; url: string },
	ownKit: boolean
): Promise<void> {
	const { action } = await Share.share(
		process.env.EXPO_OS === "ios" ? { url } : { message: url }
	);
	if (action === Share.sharedAction) {
		trackKitLinkShared(posthog, { kitSource, ownKit });
	}
}
