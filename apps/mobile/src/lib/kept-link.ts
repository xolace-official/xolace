import { routerPath } from "@/lib/router-path";

/** The link in a Telegram reminder of the question they kept (#1393). */
const KEPT_LINK = /^\/reflect\/?\?(?:[^#]*&)?kept=([^&#]+)/;

/** `useNotifications`, while someone is signed in: it knows what is open. */
let opener: ((keptId: string) => void) | null = null;

export function opensKeptLinks(open: (keptId: string) => void): () => void {
	opener = open;
	return () => {
		if (opener === open) {
			opener = null;
		}
	};
}

/**
 * Opens the link as a tap on the same reminder's push would, so never over Talk or crisis
 * help, where the router would open or go back to Reflect. False leaves it to the router.
 */
export function openKeptLink(path: string): boolean {
	const keptId = KEPT_LINK.exec(routerPath(path))?.[1];
	if (!(keptId && opener)) {
		return false;
	}
	opener(keptId);
	return true;
}
