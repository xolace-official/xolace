import { Linking, Platform } from "react-native";

const STORE_SUBSCRIPTIONS =
	Platform.OS === "android"
		? "https://play.google.com/store/account/subscriptions"
		: "https://apps.apple.com/account/subscriptions";

/**
 * Opens where the user manages their subscription: RevenueCat's management
 * link when it has one, else the store's own subscriptions page.
 */
export function openStoreSubscriptions(managementURL: string | null) {
	Linking.openURL(managementURL ?? STORE_SUBSCRIPTIONS).catch(() => undefined);
}
