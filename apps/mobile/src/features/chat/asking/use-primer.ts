import { useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { usePostHog } from "posthog-react-native";
import { useEffect, useRef } from "react";
import { useAccountFlag } from "@/store/use-account-flag";
import { trackChat } from "../analytics";
import type { Page } from "./ask-model";
import type { PrimerScreenData } from "./primer-data";
import { useAsk } from "./use-ask";
import { useReadPage } from "./use-page";
import type { XolacerRoute } from "./use-xolacer";

/** What they read before the first ask of their account on this phone. Its last page sends the request. */
export function usePrimer({
	profileId,
	stepId,
}: XolacerRoute): PrimerScreenData {
	const router = useRouter();
	const posthog = usePostHog();
	const focused = useIsFocused();
	const [, markSeen] = useAccountFlag("askPrimerSeen");
	const id = profileId as Page["xolacerProfileId"];
	const read = useReadPage(id);
	const ready = read.phase === "ready" ? read : undefined;
	const outcome = useRef<"dismissed" | "sent">("dismissed");
	/** This is on its way out already, by itself or with the whole sheet. */
	const leaving = useRef<boolean>(false);

	// biome-ignore lint/plugin/no-unreasoned-effect: tells PostHog that the primer opened, and how it was left, however that was (the button, a swipe, Back).
	useEffect(() => {
		trackChat(posthog, "xolacer_primer_shown", {});
		return () => {
			trackChat(posthog, "xolacer_primer_resolved", {
				outcome: outcome.current,
			});
		};
	}, [posthog]);

	const { ask, sending, sheet } = useAsk(
		{ name: ready?.page.displayName, profileId: id, stepId },
		{
			onSent: () => {
				outcome.current = "sent";
				leaving.current = sheet.inFront();
				markSeen();
			},
		}
	);

	const nothingToAsk = read.phase !== "loading" && ready?.footer.kind !== "ask";
	const over = nothingToAsk && focused && !sending;
	// biome-ignore lint/plugin/no-unreasoned-effect: goes back to the page, which says why, once the server has nothing left to ask here (answered or refused elsewhere, or sent while something was open over this).
	useEffect(() => {
		if (!over || leaving.current) {
			return;
		}
		leaving.current = true;
		if (router.canGoBack()) {
			router.back();
		} else {
			// A link opened this alone.
			router.dismissTo("/xolacers");
		}
	}, [over, router]);

	return {
		actions: { close: sheet.close, openHelp: sheet.openHelp, send: ask },
		state: { needs: ready?.needs, sending },
	};
}
