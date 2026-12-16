import { routeKeepingGiftCode } from "@/features/gifts/link/pending-gift";
import { noteWidgetOpen } from "@/features/widgets/widget-opens";
import { lanternSystemPath } from "@/lib/lantern-share-links";
import {
	heldLinkPath,
	linkThroughGate,
	navigationHeld,
} from "@/lib/navigation-gate";

/**
 * Rewrites a deep link before the router sees it. Lantern shares link to
 * `https://www.xolaceinc.com/lantern/<slug>`; the reader lives at
 * `library/<slug>`. Gift links (`/gift/<code>`) open the claim sheet, or keep
 * their code until someone signed in and onboarded can claim it (#1027).
 * Every other link passes through untouched. Every link passes here, cold
 * start or warm, so a widget open is noted here (#958). While the app lock covers
 * the app, a link waits and opens after unlock, and a gift link keeps its code for
 * the claim watcher (#1140).
 */
export function redirectSystemPath({
	initial,
	path,
}: {
	initial: boolean;
	path: string;
}) {
	try {
		noteWidgetOpen(path);
		const held = navigationHeld();
		return linkThroughGate(
			lanternSystemPath(routeKeepingGiftCode(path, held)),
			initial
		);
	} catch {
		// Fails closed: while the app lock covers the app, a link it couldn't read opens nothing.
		return navigationHeld() ? heldLinkPath(initial) : path;
	}
}
