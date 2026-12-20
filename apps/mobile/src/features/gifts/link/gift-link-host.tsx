import { sendRoute } from "@/lib/navigation-gate";
import { PendingLinkHost } from "@/lib/pending-links/pending-link-host";
import type { PendingOpen } from "@/lib/pending-links/pending-link-model";
import { GIFT_LINK } from "./gift-link-model";

/** The claim sheet for a kept code, else "Have a gift code?" once after onboarding; returns its path. */
function openGift(open: PendingOpen): string {
	if (open.type === "link") {
		sendRoute({
			action: "push",
			href: { params: { code: open.value }, pathname: "/gift/[code]" },
		});
		return GIFT_LINK.openPath(open.value);
	}
	sendRoute({ action: "push", href: "/gift-code" });
	return "/gift-code";
}

/**
 * Mounted while someone signed in and onboarded can claim (#1027). While it
 * is, gift links open the claim sheet directly (`+native-intent`), and
 * `PendingLinksOpener` opens the claim sheet for a code kept while no one
 * could claim, or else "Have a gift code?" once after onboarding. On Android
 * it first waits for Play's install referrer, which may carry a gift page's
 * `gift_<code>` (`LinkReferrerHost`).
 */
export function GiftLinkHost() {
	return <PendingLinkHost kind={GIFT_LINK} onOpen={openGift} />;
}
