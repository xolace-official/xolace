import { usePathname } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { create } from "zustand";
import { CANT_REACH_HELP_PATH } from "./launch-model";

/** How many are open off the router. */
const useOpenOffRoute = create(() => 0);

/**
 * Around crisis resources that open inside the root's `(cant-reach)` group without a route of
 * their own (over the app lock of the saved chats), so they hold the gate like the route does.
 */
export function CantReachHelp({ children }: { children: ReactNode }) {
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the root gate, above, that help is open.
	useEffect(() => {
		useOpenOffRoute.setState((open) => open + 1, true);
		return () => useOpenOffRoute.setState((open) => open - 1, true);
	}, []);
	return children;
}

/**
 * What `value` was when crisis resources opened off the router, until they are closed: what they
 * are drawn over may not go, and take them with it, because of what is found out meanwhile.
 */
export function useKeptForHelp<T>(value: T): T {
	const open = useOpenOffRoute() > 0;
	const [kept, setKept] = useState(value);
	if (!(open || Object.is(kept, value))) {
		setKept(value);
	}
	return open ? kept : value;
}

/** Crisis resources inside the root's `(cant-reach)` group are on screen. */
export function useOnCantReachHelp(): boolean {
	const onRoute = usePathname() === CANT_REACH_HELP_PATH;
	const offRoute = useOpenOffRoute() > 0;
	return onRoute || offRoute;
}
