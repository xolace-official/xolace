import { type Href, router } from "expo-router";
import { useSyncExternalStore } from "react";
import { goHome } from "@/lib/landing";
import { createNavigationGate } from "@/lib/navigation-gate-model";

/** Where self-started navigation goes, and how: the gate opens it now or after unlock. */
export type GateRoute =
	| { how: "push" | "navigate"; href: Href }
	| { how: "home" };

function openRoute(route: GateRoute) {
	if (route.how === "home") {
		goHome();
	} else if (route.how === "navigate") {
		router.navigate(route.href);
	} else {
		router.push(route.href);
	}
}

/**
 * On iOS a screen presented after the app lock's cover stacks above it (#1140), so
 * nothing the app starts by itself opens while covered: the app lock holds this gate,
 * and the latest route opens after unlock.
 */
const gate = createNavigationGate<GateRoute>(openRoute);

/** Opens a route now, or after unlock while the app lock covers the app. */
export const sendRoute = (route: GateRoute) => gate.send(route);

/** The app lock: held while covered; letting go opens what waited. */
export const holdNavigation = (held: boolean) => gate.hold(held);

/** A sign-out: forgets what waited, so it never opens. */
export const dropRoute = () => gate.drop();

export const navigationHeld = () => gate.held();

/** For hosts that wait for unlock before deciding to open anything. */
export const useNavigationHeld = () =>
	useSyncExternalStore(gate.subscribe, gate.held);
