import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction } from "convex/react";
import { router } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_SHARE } from "./copy";
import { shareLink } from "./native-share";
import type { ShareAskData } from "./share-ask-data";
import { nameReady, refusalLine, type ShareAsk } from "./share-model";
import type { KitToShare } from "./use-share-kit";

/**
 * The sheet before a maker's link goes out (#1240). Sending from it answers
 * everything it shows: the name, their piece going along, and the words that
 * give something away. The server may ask again, when the kit changed meanwhile.
 */
export function useShareAsk(kit: KitToShare, asked: ShareAsk): ShareAskData {
	const getLink = useAction(api.kits.share.link);
	const posthog = usePostHog();
	const [ask, setAsk] = useState(asked);
	const [firstName, setFirstName] = useState("");
	const sending = useSingleFlight();

	const send = () =>
		sending.run(async () => {
			try {
				const result = await getLink({
					...kit,
					acknowledged: true,
					agreedPiece: ask.piece ? true : undefined,
					firstName: ask.firstName ? firstName.trim() : undefined,
				});
				if (result.ok) {
					await shareLink(posthog, result, true);
					router.back();
				} else if (result.code === "ask") {
					setAsk({
						...result.ask,
						// The name they typed still stands: keep its field.
						firstName: ask.firstName,
					});
				} else if (result.code === "crisis") {
					router.replace("/crisis-resources");
				} else {
					toast(refusalLine(result.code), { variant: "warning" });
				}
			} catch (error) {
				captureException(error);
				toast(KIT_SHARE.failed, { variant: "danger" });
			}
		});

	return {
		actions: {
			send: () => {
				send();
			},
			setFirstName,
		},
		state: {
			ask,
			busy: sending.busy,
			firstName,
			ready: nameReady(ask, firstName),
		},
	};
}
