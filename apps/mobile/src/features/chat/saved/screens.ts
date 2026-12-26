import type { RootScreen } from "@/lib/root-screen";

/** What the app lock keeps private of the root's `(cant-reach)` group: the same as signed in. */
export const offlineScreens: readonly RootScreen[] = [
	{ capture: "blocked", name: "saved-chats/[conversationId]" },
	{ capture: "allowed", name: "need-help" },
];
