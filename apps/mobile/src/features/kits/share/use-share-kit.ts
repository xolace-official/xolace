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
import { askParams, refusalLine } from "./share-model";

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
	const getLink = useAction(api.kits.share.link);
	const posthog = usePostHog();
	const [care, setCare] = useState(false);
	const sending = useSingleFlight();

	const send = () =>
		sending.run(async () => {
			if (!kit) {
				return;
			}
			try {
				const result = await getLink(kit);
				if (result.ok) {
					await shareLink(posthog, result, ownKit);
				} else if (result.code === "ask") {
					router.push({
						params: { ...kit, ...askParams(result.ask) },
						pathname: "/kits/share",
					});
				} else if (result.code === "crisis") {
					setCare(true);
				} else {
					toast(refusalLine(result.code), { variant: "warning" });
				}
			} catch (error) {
				captureException(error);
				toast(KIT_SHARE.failed, { variant: "danger" });
			}
		});

	return {
		busy: sending.busy,
		care,
		closeCare: () => setCare(false),
		send: () => {
			send();
		},
	};
}
