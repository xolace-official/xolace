import { type Href, useNavigation, useRouter } from "expo-router";
import { pathsIn } from "../paths";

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
		/**
		 * Runs it once this screen is in front. What is over it can be gone for whoever closed it and
		 * still be leaving here, for longer than a fast answer takes.
		 */
		onceInFront: (run: () => void) => {
			if (navigation.isFocused()) {
				run();
				return;
			}
			const stop = navigation.addListener("focus", () => {
				stop();
				run();
			});
		},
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
		toChats: () => router.dismissTo("/connect"),
		/** `stepId`: the twig that asking one of them completes. It would be forgotten if left out. */
		toRoster: (stepId?: string) =>
			router.dismissTo({
				params: stepId ? { stepId } : {},
				pathname: "/xolacers",
			}),
	};
}
