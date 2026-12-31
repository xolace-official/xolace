import { opensKitPrompt } from "@/features/kits/link/kit-link-model";
import { noteLaunchLink } from "@/features/navigation/launch-link";
import { LINK_KINDS } from "@/features/navigation/link-kinds";
import { noteWidgetOpen } from "@/features/widgets/widget-opens";
import { openKeptLink } from "@/lib/kept-link";
import { lanternSystemPath } from "@/lib/lantern-share-links";
import {
	heldLinkPath,
	linkThroughGate,
	navigationHeld,
} from "@/lib/navigation-gate";
import { routeKeepingLinks } from "@/lib/pending-links/pending-links";

/**
 * Rewrites a deep link before the router sees it. Lantern shares link to
 * `https://www.xolaceinc.com/lantern/<slug>`; the reader lives at
 * `library/<slug>`. Pending links (`LINK_KINDS`: `/gift/<code>`, `/kit/<id>`)
 * open their screen, or keep their value until someone signed in and onboarded
 * can open it (#1027), leaving the screen they're on. Every other link passes through
 * untouched. Every link passes here, cold start or warm, so a widget open is noted here (#958). While the app lock covers
 * the app, a link waits and opens after unlock, and a pending link keeps its value
 * for its host (#1140). A warm link to the question they kept opens as its reminder's push would (#1393).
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
		if (opensKitPrompt(path)) {
			return heldLinkPath(initial);
		}
		if (!initial && openKeptLink(path)) {
			return null;
		}
		const held = navigationHeld();
		const route = routeKeepingLinks(LINK_KINDS, path, held);
		if (route === null) {
			return heldLinkPath(initial);
		}
		const link = lanternSystemPath(route);
		if (initial) {
			noteLaunchLink(link);
		}
		return linkThroughGate(link, initial);
	} catch {
		// Fails closed: while the app lock covers the app, a link it couldn't read opens nothing.
		return navigationHeld() ? heldLinkPath(initial) : path;
	}
}
