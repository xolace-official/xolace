import { routeKeepingGiftCode } from "@/features/gifts/link/pending-gift";
import { noteWidgetOpen } from "@/features/widgets/widget-opens";
import { lanternSystemPath } from "@/lib/lantern-share-links";

/**
 * Rewrites a deep link before the router sees it. Lantern shares link to
 * `https://www.xolaceinc.com/lantern/<slug>`; the reader lives at
 * `library/<slug>`. Gift links (`/gift/<code>`) open the claim sheet, or keep
 * their code until someone signed in and onboarded can claim it (#1027).
 * Every other link passes through untouched. Every link passes here, cold
 * start or warm, so a widget open is noted here (#958).
 */
export function redirectSystemPath({
	path,
}: {
	initial: boolean;
	path: string;
}) {
	try {
		noteWidgetOpen(path);
		return lanternSystemPath(routeKeepingGiftCode(path));
	} catch {
		return path;
	}
}
