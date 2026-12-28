import { type Href, useNavigation, useRouter } from "expo-router";
import { onceInFront } from "@/lib/age-ask";
import { pathsIn, requestsHref } from "../paths";
import type { Way } from "./ask-model";

/** What brought them to the roster, for each screen of its sheet to hand on. */
export interface Kept {
	/** The kindling twig that asking one of them completes. */
	stepId?: string;
	/** They are in the middle of writing something under the sheet. */
	writing?: string;
}
/** As a route's params, which would carry an absent one as the word "undefined". */
export const keptIn = ({ stepId, writing }: Kept) => ({
	...(stepId && { stepId }),
	...(writing && { writing }),
});

/**
 * Around the roster, a Xolacer's page and the first ask, which share one sheet with a stack of its
 * own. Closing it goes back to wherever it was opened from, however far into it they are.
 */
export function useSheet() {
	const navigation = useNavigation();
	const router = useRouter();
	/** Not when a link opened the app on it. */
	const hasBeneath = () => navigation.getParent()?.canGoBack() === true;
	return {
		close: () => {
			if (hasBeneath()) {
				navigation.getParent()?.goBack();
			} else {
				router.dismissTo("/connect");
			}
		},
		/** Nothing has opened over this screen, and they haven't left it. */
		inFront: () => navigation.isFocused(),
		onceInFront: (run: () => void) => onceInFront(navigation, run),
		openHelp: () => router.push(pathsIn(false).help),
		/** In the sheet's place, so that Back leads to where it was opened from. */
		replaceWith: (href: Href) => {
			if (hasBeneath()) {
				router.dismissTo(href);
			} else {
				router.dismissTo("/connect");
				router.push(href);
			}
		},
		/** `kept`: what the roster was opened with, which it would forget if left out. */
		take: (way: Way, kept: Kept) => {
			switch (way) {
				case "chats":
					router.dismissTo("/connect");
					break;
				case "requests":
					router.dismissTo(requestsHref());
					break;
				default:
					router.dismissTo({ params: keptIn(kept), pathname: "/xolacers" });
			}
		},
	};
}
