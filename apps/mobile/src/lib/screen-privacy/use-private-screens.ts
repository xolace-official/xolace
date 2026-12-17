import { useRootNavigationState } from "expo-router";
import { useLayoutEffect } from "react";
import type { RootScreen } from "@/lib/root-screen";
import { privateScreensShown } from "@/lib/screen-privacy/private-screens";
import { showPrivateScreens } from "@/lib/screen-privacy/screen-privacy";

/**
 * Keys joined into one string, so the effect runs only when the set changes.
 * Route keys hold no line breaks.
 */
const SEPARATOR = "\n";

/**
 * Tells screen privacy which blocked screens are on show, and whether an allowed one is,
 * from the root navigation state.
 * Mount it in a component of its own: it renders on every navigation.
 */
export function usePrivateScreens(registry: readonly RootScreen[]) {
	const { allowedOnShow, keys } = privateScreensShown(
		useRootNavigationState(),
		registry
	);
	const shown = keys.join(SEPARATOR);
	useLayoutEffect(() => {
		showPrivateScreens({
			allowedOnShow,
			keys: shown ? shown.split(SEPARATOR) : [],
		});
	}, [allowedOnShow, shown]);
	useLayoutEffect(
		() => () => showPrivateScreens({ allowedOnShow: false, keys: [] }),
		[]
	);
}
