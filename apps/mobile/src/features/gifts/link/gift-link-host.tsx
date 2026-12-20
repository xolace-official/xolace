import { sendRoute } from "@/lib/navigation-gate";
import { PendingLinkHost } from "@/lib/pending-links/pending-link-host";
import type { PendingOpen } from "@/lib/pending-links/pending-link-model";
import { GIFT_LINK } from "./gift-link-model";

interface Props {
	/** Is a sheet or modal up? The claim sheet waits for it to close. */
	isPresented: (pathname: string) => boolean;
	/** Nothing covers the app: the launch cover has gone and the app lock is open. */
	uncovered: boolean;
}

/** The claim sheet for a kept code, else "Have a gift code?" once after onboarding. */
function openGift(open: PendingOpen) {
	if (open.type === "link") {
		sendRoute({
			action: "push",
			href: { params: { code: open.value }, pathname: "/gift/[code]" },
		});
	} else {
		sendRoute({ action: "push", href: "/gift-code" });
	}
}

/**
 * Mounted while someone signed in and onboarded can claim (#1027). While it
 * is, gift links open the claim sheet directly (`+native-intent`). When it
 * mounts, after sign-in, signup and onboarding, it opens the claim sheet for
 * a code kept while no one could claim, or else "Have a gift code?" once
 * after onboarding. On Android it first waits for Play's install referrer,
 * which may carry a gift page's `gift_<code>` (`LinkReferrerHost`).
 */
export function GiftLinkHost({ isPresented, uncovered }: Props) {
	return (
		<PendingLinkHost
			isPresented={isPresented}
			kind={GIFT_LINK}
			onOpen={openGift}
			uncovered={uncovered}
		/>
	);
}
