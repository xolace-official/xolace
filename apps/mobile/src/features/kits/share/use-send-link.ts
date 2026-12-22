import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction } from "convex/react";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { useFocusEffect } from "expo-router";
import { usePostHog } from "posthog-react-native";
import { useRef } from "react";
import { toast } from "@/components/shared/toast";
import { trackKitLinkShared } from "@/lib/kit-analytics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { KIT_SHARE } from "./copy";
import { shareLink } from "./native-share";
import { refusalLine, type ShareAsk } from "./share-model";

type Sent = FunctionArgs<typeof api.kits.share.link>;
type Result = FunctionReturnType<typeof api.kits.share.link>;

interface Answers {
	/** The maker is still to give or hear something first. */
	onAsk: (ask: ShareAsk, sent: Sent) => void;
	/** The kit's words read as a crisis: nothing went out. */
	onCrisis: () => void;
	/** The phone's share sheet has closed. */
	onSent: () => void;
}

/**
 * Gets a kit's link and hands it to the phone's share sheet (#1240). The first
 * time its words are checked, which takes seconds: nothing that comes back
 * opens, moves or speaks over another screen once they've left this one.
 */
export function useSendLink({ onAsk, onCrisis, onSent }: Answers) {
	const getLink = useAction(api.kits.share.link);
	const posthog = usePostHog();
	const sending = useSingleFlight();
	const here = useRef<boolean>(true);
	// A screen under another one stays mounted, so leaving is losing focus.
	useFocusEffect(() => {
		here.current = true;
		return () => {
			here.current = false;
		};
	});

	const answer = async (result: Result, sent: Sent, ownKit: boolean) => {
		if (result.ok) {
			if (await shareLink(result.url)) {
				trackKitLinkShared(posthog, { kitSource: result.kitSource, ownKit });
			}
			if (here.current) {
				onSent();
			}
		} else if (result.code === "ask") {
			onAsk(result.ask, sent);
		} else if (result.code === "crisis") {
			onCrisis();
		} else {
			toast(refusalLine(result.code), { variant: "warning" });
		}
	};

	const send = (args: Sent, { ownKit }: { ownKit: boolean }) =>
		sending.run(async () => {
			try {
				const result = await getLink(args);
				if (here.current) {
					await answer(result, args, ownKit);
				}
			} catch (error) {
				captureException(error);
				if (here.current) {
					toast(KIT_SHARE.failed, { variant: "danger" });
				}
			}
		});

	return { busy: sending.busy, send };
}
