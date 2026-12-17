import { usePathname, useRouter } from "expo-router";
import {
	openBrowserAsync,
	WebBrowserPresentationStyle,
} from "expo-web-browser";
import { usePostHog } from "posthog-react-native";
import { trackHelpOpened } from "@/lib/feedback-analytics";

/** The FAQ on xolaceinc.com; `#<topic>` opens that topic (#1065). */
const FAQ_URL = "https://www.xolaceinc.com/faq";

/** The FAQ's topic anchors a help menu may open; one per screen that has one. */
export type HelpTopic = "pieces";

export interface HelpMenuActions {
	onHelp: () => void;
	onReport: () => void;
}

/**
 * What the ⋯ help menu does from the screen it sits on (#1067): Help opens
 * the FAQ at `topic` in the in-app browser sheet, as the legal links do, so
 * closing it lands back on the screen as it was; Report a problem opens the
 * feedback sheet at its report step with this screen as where it came from.
 * The route renders `<HelpMenu {...useHelpMenu("pieces")} />`.
 */
export function useHelpMenu(topic: HelpTopic): HelpMenuActions {
	const posthog = usePostHog();
	const router = useRouter();
	const from = usePathname();
	return {
		onHelp: () => {
			trackHelpOpened(posthog, from);
			openBrowserAsync(`${FAQ_URL}#${topic}`, {
				presentationStyle: WebBrowserPresentationStyle.AUTOMATIC,
			}).catch(() => undefined);
		},
		onReport: () =>
			router.push({ params: { from, kind: "bug" }, pathname: "/feedback" }),
	};
}
