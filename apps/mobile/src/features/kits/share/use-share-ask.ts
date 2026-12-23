import { router } from "expo-router";
import { useState } from "react";
import type { ShareAskScreenData } from "./share-ask-data";
import { nameReady, type ShareAsk } from "./share-model";
import { useSendLink } from "./use-send-link";
import type { KitToShare } from "./use-share-kit";

/**
 * The sheet before a maker's link goes out (#1240). Sending from it answers
 * everything it shows: the name, their piece going along, and the words that
 * give something away. The server may ask again, when the kit changed meanwhile.
 */
export function useShareAsk(
	kit: KitToShare,
	asked: ShareAsk
): ShareAskScreenData {
	const [ask, setAsk] = useState(asked);
	const [firstName, setFirstName] = useState("");
	const { busy, send } = useSendLink({
		// The name they typed still stands: keep its field.
		onAsk: (again) => setAsk({ ...again, firstName: ask.firstName }),
		onCrisis: () => router.replace("/crisis-resources"),
		onSent: () => router.back(),
	});

	return {
		actions: {
			send: () => {
				send(
					{
						...kit,
						acknowledged: true,
						agreedPiece: ask.piece ? true : undefined,
						firstName: ask.firstName ? firstName.trim() : undefined,
					},
					{ ownKit: true }
				);
			},
			setFirstName,
		},
		state: { ask, busy, firstName, ready: nameReady(ask, firstName) },
	};
}
