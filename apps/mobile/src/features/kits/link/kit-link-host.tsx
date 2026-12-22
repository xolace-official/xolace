import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { sendRoute } from "@/lib/navigation-gate";
import { PendingLinkHost } from "@/lib/pending-links/pending-link-host";
import type { PendingOpen } from "@/lib/pending-links/pending-link-model";
import { KIT_LINK } from "./kit-link-model";

/** The kept link's kit page; returns its path. Kits have no prompt, so only a link comes. */
function openKit(open: PendingOpen): string {
	if (open.type === "prompt") {
		return "/kits";
	}
	sendRoute({
		action: "push",
		href: {
			params: { origin: open.origin, shareId: open.value },
			pathname: "/kit/[shareId]",
		},
	});
	return KIT_LINK.openPath(open.value);
}

/**
 * Lets kit links open while someone signed in and onboarded can take one in:
 * not with the safeguard on, when the link waits on the phone (#1194).
 */
export function KitLinkHost() {
	const open = useQuery(api.kits.share.linksOpen, {
		now: useQueryNow(HOUR_MS),
	});
	return open ? <PendingLinkHost kind={KIT_LINK} onOpen={openKit} /> : null;
}
