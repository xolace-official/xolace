import { type Href, usePathname } from "expo-router";
import { useEffect } from "react";
import { LANDING } from "@/lib/landing";
import { sendRoute } from "@/lib/navigation-gate";
import { opensOnlyTheApp, routerPath } from "@/lib/router-path";
import type { RootGate } from "./root-gate";

/** Where the link that started the app goes, until the app has opened. */
let link: Href | null = null;
/** The can't-reach message was open meanwhile, and the router let go of the link. */
let detoured = false;

/** `+native-intent`: the app starts by this link. */
export function noteLaunchLink(path: string) {
	const route = routerPath(path);
	link = opensOnlyTheApp(route) ? null : (route as Href);
}

/** The link to open now, if any. A plain function: the React Compiler takes a module's variable for a constant. */
function takeLink(gate: RootGate, pathname: string): Href | null {
	if (gate === "loading") {
		return null;
	}
	if (gate === "(cant-reach)") {
		detoured = true;
		if (pathname.startsWith("/saved-chats")) {
			link = null;
		}
		return null;
	}
	const opens = gate === "(protected)" && detoured;
	if (opens && pathname === "/") {
		return null;
	}
	const next = opens && pathname === LANDING ? link : null;
	link = null;
	detoured = false;
	return next;
}

/**
 * For the root layout. The router drops a link whose group is shut when it first draws, and the
 * navigation gate drops one it holds for the app lock, so a cold start that showed the can't-reach
 * message on its way would end on Today. The link opens then after all, after any unlock. It waits
 * for Today, whose first `dismissTo` takes away anything opened before it. Someone who opened
 * their saved chats meanwhile, or whom a notification took elsewhere, stays there.
 */
export function useLaunchLink(gate: RootGate) {
	const pathname = usePathname();
	// biome-ignore lint/plugin/no-unreasoned-effect: opens a route (expo-router) once the signed-in app shows its first one.
	useEffect(() => {
		const href = takeLink(gate, pathname);
		if (href !== null) {
			sendRoute({ action: "navigate", href });
		}
	}, [gate, pathname]);
}
