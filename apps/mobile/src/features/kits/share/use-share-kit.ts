import { router } from "expo-router";
import { useState } from "react";
import { askParams } from "./share-model";
import { useSendLink } from "./use-send-link";

export interface ShareKit {
	/** Getting the link: the first time, its words are being checked. */
	busy: boolean;
	/** The kit's words read as a crisis: the care sheet is open, and nothing went out. */
	care: boolean;
	closeCare: () => void;
	send: () => void;
}

/** A kit to send: by its id, or by the link they opened, which they pass on. */
export type KitToShare = { kitId: string } | { shareId: string };

/**
 * "Share" and "Send a link" (#1240): the kit's link, straight into the phone's
 * share sheet. When the maker is still to give a name, agree to their piece or
 * hear what the words give away, a sheet asks first (`use-share-ask.ts`).
 */
export function useShareKit(kit: KitToShare | null, ownKit: boolean): ShareKit {
	const [care, setCare] = useState(false);
	const { busy, send } = useSendLink({
		onAsk: (ask) =>
			router.push({
				params: { ...kit, ...askParams(ask) },
				pathname: "/kits/share",
			}),
		onCrisis: () => setCare(true),
		onSent: () => undefined,
	});

	return {
		busy,
		care,
		closeCare: () => setCare(false),
		send: () => {
			if (kit) {
				send(kit, { ownKit });
			}
		},
	};
}
