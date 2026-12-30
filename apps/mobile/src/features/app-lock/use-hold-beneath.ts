import { useEffect, useLayoutEffect } from "react";
import { dropHeldToast, holdToasts } from "@/components/shared/toast";
import type { AppLockView } from "@/features/app-lock/app-lock-types";
import { quietAnnouncements } from "@/lib/announce";
import {
	dropRoute,
	holdNavigation,
	rememberLockAtLaunch,
} from "@/lib/navigation-gate";
import { followLock } from "@/lib/screen-privacy/screen-privacy";

type Beneath = Pick<
	AppLockView,
	"blocksCapture" | "blursSwitcher" | "covered" | "holdsNavigation"
>;

const NOTHING_HELD: Beneath = {
	blocksCapture: false,
	blursSwitcher: false,
	covered: false,
	holdsNavigation: false,
};

/**
 * While covered, nothing new shows, speaks or opens beneath: a toast waits for unlock (only
 * the latest), announcements are dropped, and a route the app starts by itself waits (only
 * the latest). Speech comes back first, so the toast that waited is read out when it
 * shows, and the route that waited opens last. Toasts and routes are held from the moment the
 * app leaves with the lock on (`holdsNavigation`), not from the lock on return: a tapped
 * notification can reach JS in between. A toast already up stays until the cover. Screen privacy
 * follows too (`lib/screen-privacy`): on Android, capture blocks go before the cover's
 * window opens; on iOS, once the cover has rendered (the layout effect below).
 */
export function holdBeneath({
	blocksCapture,
	blursSwitcher,
	covered,
	holdsNavigation,
}: Beneath) {
	followLock({ blocksCapture, blursSwitcher });
	quietAnnouncements(covered);
	holdToasts({ covered, held: holdsNavigation });
	// Letting go opens the route that waited, which can throw. Whoever let go (the
	// AppState handler, the unlock's layout effect) still has work after this.
	try {
		holdNavigation(holdsNavigation);
	} catch (error) {
		console.error("[app-lock] the route that waited couldn't open:", error);
	}
}

/**
 * Follows the cover from a layout effect, so the first render and an account change hold
 * before any passive effect beneath can toast. An account change or an unmount (a sign-out
 * while locked) drops what waited, so it never shows for someone else or signed out. Whether the lock is on is kept
 * for the next launch, whose link is rewritten before the setting is read: only turning
 * it off or signing out (the root layout) forgets it, not an unmount for an update or an
 * unreachable Xolace.
 */
export function useHoldBeneath(
	{
		blocksCapture,
		blursSwitcher,
		covered,
		holdsNavigation,
		status,
	}: AppLockView,
	userId: string | null
) {
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the native screen guard what to hold (capture, switcher blur, navigation) before paint.
	useLayoutEffect(() => {
		holdBeneath({ blocksCapture, blursSwitcher, covered, holdsNavigation });
	}, [blocksCapture, blursSwitcher, covered, holdsNavigation]);
	// biome-ignore lint/plugin/no-unreasoned-effect: saves whether the lock is on, for the next launch's navigation gate (storage).
	useEffect(() => {
		if (status !== "loading") {
			rememberLockAtLaunch(status !== "off");
		}
	}, [status]);
	// One account's waiting toast and route never show for the next (A, signed out, B in place).
	// biome-ignore lint/correctness/useExhaustiveDependencies: userId is the trigger: the cleanup drops the held toast and route each time the account changes.
	// biome-ignore lint/plugin/no-unreasoned-effect: drops the held toast and route (module state) when the account changes.
	useLayoutEffect(
		() => () => {
			dropHeldToast();
			dropRoute();
		},
		[userId]
	);
	// biome-ignore lint/plugin/no-unreasoned-effect: releases every native hold when the lock unmounts.
	useLayoutEffect(
		() => () => {
			holdBeneath(NOTHING_HELD);
		},
		[]
	);
}
