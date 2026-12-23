import { router } from "expo-router";
import { useState } from "react";
import type { ShareAskScreenData } from "./share-ask-data";
import { nameReady, type ShareAsk } from "./share-model";
import { useSendFix } from "./use-send-fix";
import { type Answers, useSendLink } from "./use-send-link";
import type { KitToShare } from "./use-share-kit";

/**
 * The sheet before a maker's link goes out (#1240). Sending from it answers
 * everything it shows: the name, their piece going along, and the words that
 * give something away. With `fix`, it goes to the team for its link (#1247). The server may ask again, when the kit changed meanwhile.
 */
export function useShareAsk(
	kit: KitToShare,
	asked: ShareAsk,
	fix: boolean
): ShareAskScreenData {
	const [ask, setAsk] = useState(asked);
	const [firstName, setFirstName] = useState("");
	const answers: Answers = {
		// The name they typed still stands: keep its field.
		onAsk: (again) => setAsk({ ...again, firstName: ask.firstName }),
		onCrisis: () => router.replace("/crisis-resources"),
		onSent: () => router.back(),
	};
	const link = useSendLink(answers);
	const toTeam = useSendFix(answers);

	return {
		actions: {
			send: () => {
				const said = {
					acknowledged: true,
					agreedPiece: ask.piece ? true : undefined,
					firstName: ask.firstName ? firstName.trim() : undefined,
				};
				if (fix && "kitId" in kit) {
					toTeam.send({ ...said, kitId: kit.kitId });
				} else {
					link.send({ ...kit, ...said }, { ownKit: true });
				}
			},
			setFirstName,
		},
		state: {
			ask,
			busy: link.busy || toTeam.busy,
			firstName,
			fix,
			ready: nameReady(ask, firstName),
		},
	};
}
