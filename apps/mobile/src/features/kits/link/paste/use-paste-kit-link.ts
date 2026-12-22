import { api } from "@xolace/backend/api";
import { useQuery } from "convex/react";
import { isPasteButtonAvailable } from "expo-clipboard";
import { useState } from "react";
import { HOUR_MS, useQueryNow } from "@/lib/convex/use-query-now";
import { keepLink, useCameByLink } from "@/lib/pending-links/pending-links";
import { KIT_LINK, kitFromPaste } from "../kit-link-model";

/**
 * Pasting a kit's link after an App Store install, which carries nothing over
 * (#1187). Offered on an iPhone no kit link ever reached, while kits are on and
 * no safeguard holds links back. The app never looks at the clipboard: it only
 * gets what someone hands it with the system's Paste button. The link is kept
 * as any other that waits, so the kit's page opens and nothing is added.
 */
export function usePasteKitLink(onKept: () => void) {
	const cameByLink = useCameByLink(KIT_LINK);
	const possible = isPasteButtonAvailable && !cameByLink;
	const now = useQueryNow(HOUR_MS);
	const asks = useQuery(
		api.kits.share.asksForLink,
		possible ? { now } : "skip"
	);
	const [refused, setRefused] = useState(false);

	const paste = (text: string) => {
		const id = kitFromPaste(text);
		setRefused(id === undefined);
		if (id !== undefined) {
			keepLink(KIT_LINK, id, "paste");
			onKept();
		}
	};

	return { offered: possible && asks === true, paste, refused };
}
