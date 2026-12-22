import { sendRoute } from "@/lib/navigation-gate";
import { noteLinkPromptDue } from "@/lib/pending-links/link-prompts";
import { PendingLinkHost } from "@/lib/pending-links/pending-link-host";
import type { PendingOpen } from "@/lib/pending-links/pending-link-model";
import { KIT_LINK, kitLinkHref } from "./kit-link-model";
import { useKitPastePrompt } from "./paste/use-kit-paste-prompt";
import { useKitLinksOpen } from "./use-kit-links-open";

/** The kept link's kit page, else "Got a kit link?" once after a sign-in; returns its path. */
function openKit(open: PendingOpen): string {
	if (open.type === "prompt") {
		// Still due until the sheet shows its button, so the sheet knows it was asked for.
		noteLinkPromptDue(KIT_LINK);
		sendRoute({ action: "push", href: "/kits/link" });
		return "/kits/link";
	}
	sendRoute({ action: "push", href: kitLinkHref(open.value, open.origin) });
	return KIT_LINK.openPath(open.value);
}

/**
 * Lets kit links open while someone signed in and onboarded can take one in:
 * not with the safeguard on, when the link waits on the phone (#1194).
 */
export function KitLinkHost() {
	const canPrompt = useKitPastePrompt();
	return useKitLinksOpen() ? (
		<PendingLinkHost canPrompt={canPrompt} kind={KIT_LINK} onOpen={openKit} />
	) : null;
}
