import { type Href, router } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";
import { goHome } from "@/lib/landing";
import { createNavigationGate } from "@/lib/navigation-gate-model";
import { opensOnlyTheApp, routerPath } from "@/lib/router-path";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";

/**
 * Where self-started navigation goes, and how: the gate opens it now or after unlock.
 * `before` makes way for the route, just before it opens. That and `onOpen` run only when
 * the route really opens, never for one a later route replaced or a sign-out dropped, so
 * state that says the screen is up stays true; `onDrop` runs for those instead.
 */
export type GateRoute = (
	| { action: "push" | "navigate" | "replace" | "dismissTo"; href: Href }
	| { action: "home" }
) & { before?: () => void; onOpen?: () => void; onDrop?: () => void };

function openRoute(route: GateRoute) {
	route.before?.();
	if (route.action === "home") {
		goHome();
	} else {
		router[route.action](route.href);
	}
	route.onOpen?.();
}

/**
 * On iOS a screen presented after the app lock's cover stacks above it (#1140), so
 * nothing the app starts by itself opens while covered: the app lock holds this gate,
 * and the latest route opens after unlock.
 *
 * A cold start's link is rewritten before the app lock has read its setting, so the
 * gate starts held when the lock was on last time; the app lock takes over once it
 * mounts, and a launch that ends up signed out lets go (the root layout).
 */
const LOCK_ON = "xolace-app-lock-on";
const gate = createNavigationGate<GateRoute>(
	openRoute,
	{ held: zustandJSONStorage.getItem(LOCK_ON) === "1" },
	(route) => route.onDrop?.()
);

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

/** The app lock: whether the next launch starts held. Not secret, just a hint. */
export function rememberLockAtLaunch(on: boolean) {
	zustandJSONStorage.setItem(LOCK_ON, on ? "1" : "0").catch(() => undefined);
}

/** What the router gets for a link while held: nothing warm, the landing at a cold start. */
export const heldLinkPath = (initial: boolean) => (initial ? "/" : null);

/**
 * `+native-intent`: a link opens now, or waits for unlock. While held, the router gets a
 * path that leaves the screen as it is (`heldLinkPath`), and the link waits as a router
 * path: a URL would go out to the OS and come back as a second link. A link that only
 * opens the app has nothing to wait for.
 */
export function linkThroughGate(path: string, initial: boolean): string | null {
	if (!gate.held()) {
		return path;
	}
	const route = routerPath(path);
	if (!opensOnlyTheApp(route)) {
		gate.send({ action: "navigate", href: route as Href });
	}
	return heldLinkPath(initial);
}

/**
 * The root layout: a launch that started held but never reaches the signed-in app
 * (signed out, onboarding) has no app lock to let go, so it lets go here and drops
 * the link it held. Only a sign-out forgets that the lock was on.
 */
export function useLetGoOutsideApp(outside: boolean, signedOut: boolean) {
	// biome-ignore lint/plugin/no-unreasoned-effect: releases the module-level navigation gate outside the signed-in app.
	useEffect(() => {
		if (outside) {
			gate.drop();
			gate.hold(false);
		}
	}, [outside]);
	// biome-ignore lint/plugin/no-unreasoned-effect: forgets the launch lock in storage on sign-out.
	useEffect(() => {
		if (signedOut) {
			rememberLockAtLaunch(false);
		}
	}, [signedOut]);
}
