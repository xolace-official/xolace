import type { NativeTabsTriggerIconProps } from "expo-router/native-tabs";

export interface TabSpec {
	readonly avatar?: true;
	/** Connect's unread count; Make's dot while a piece settled unseen (#1005). */
	readonly badge?: "unread" | "pieces";
	readonly icon: NativeTabsTriggerIconProps;
	readonly label: string;
	readonly name: string;
	readonly ownInsets?: boolean;
	/** iOS draws a search-role tab apart, a glass button beside the bar; Android as a fifth tab. */
	readonly role?: "search";
}

export const TABS: readonly TabSpec[] = [
	{
		icon: {
			md: "wb_twilight",
			sf: { default: "sun.horizon", selected: "sun.horizon.fill" },
		},
		label: "Today",
		name: "today",
	},
	{
		icon: { md: "explore", sf: { default: "safari", selected: "safari.fill" } },
		label: "Explore",
		name: "explore",
		// A topic's cover runs under the bar (`contentInsetAdjustmentBehavior="never"`); every
		// other Explore screen sets "automatic" itself. iOS only: on Android the flag also drops
		// the tab bar's bottom inset, and the topic's cover sits below an opaque bar there.
		ownInsets: process.env.EXPO_OS === "ios",
	},
	{
		badge: "unread",
		icon: {
			md: "forum",
			sf: {
				default: "bubble.left.and.bubble.right",
				selected: "bubble.left.and.bubble.right.fill",
			},
		},
		label: "Connect",
		name: "connect",
	},
	{
		avatar: true,
		icon: {
			md: "account_circle",
			sf: {
				default: "person.crop.circle",
				selected: "person.crop.circle.fill",
			},
		},
		label: "You",
		name: "you",
	},
	{
		badge: "pieces",
		icon: { md: "add", sf: "plus" },
		label: "Make",
		name: "make",
		role: "search",
	},
];
