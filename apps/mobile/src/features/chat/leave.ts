import type { useRouter } from "expo-router";

/** Closes the screen in front, onto the chats where a link opened it with nothing beneath. */
export function leave(router: ReturnType<typeof useRouter>) {
	if (router.canGoBack()) {
		router.back();
	} else {
		router.dismissTo("/connect");
	}
}
