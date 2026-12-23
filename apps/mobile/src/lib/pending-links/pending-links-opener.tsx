import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { LANDING } from "@/lib/landing";
import { navigationHeld } from "@/lib/navigation-gate";
import { linkOpener, setLinkOpening, useOpenableKinds } from "./link-openers";
import { msUntilShowTimeout, type OpenGate, openerStep } from "./open-gate";
import type { LinkKind } from "./pending-link-model";
import { takeNextPendingLink, usePendingLinksChanged } from "./pending-links";

interface Props {
	/** Is a sheet or modal up? What it opens waits for it to close. */
	isPresented: (pathname: string) => boolean;
	/** In the order they open when several are waiting. */
	kinds: readonly LinkKind[];
	/** Nothing covers the app: the launch cover has gone and the app lock is open. */
	uncovered: boolean;
}

/**
 * The one opener of kept links, for every kind whose host is mounted: after
 * sign-in, signup and onboarding, and once the app is uncovered. It opens one
 * at a time, in `kinds` order: the next waits until the screen the last one
 * opened has shown and gone (`openerStep`), and prompts come last, on the
 * landing (`takeNextPendingLink`). On Android a kind with nothing
 * newer of its own first waits for the install referrer (`LinkReferrerHost`).
 */
export function PendingLinksOpener({ isPresented, kinds, uncovered }: Props) {
	const pathname = usePathname();
	const stored = usePendingLinksChanged();
	const openable = useOpenableKinds();
	const gate = useRef<OpenGate>(null);
	/** Bumped when an opened screen's time to show runs out, to look again. */
	const [timedOut, setTimedOut] = useState(0);

	// biome-ignore lint/correctness/useExhaustiveDependencies: stored, openable and timedOut are triggers: look again once a value is kept, the referrer read, a kind's host mounts, or a screen never showed.
	// biome-ignore lint/plugin/no-unreasoned-effect: opens a kept link (expo-router) once nothing covers the app.
	useEffect(() => {
		const view = {
			now: Date.now(),
			pathname,
			presented: isPresented(pathname),
			// The lock may have engaged since this render: read it now.
			uncovered: uncovered && !navigationHeld(),
		};
		gate.current = openerStep(gate.current, view, () => {
			const next = takeNextPendingLink(
				kinds,
				Platform.OS,
				pathname === LANDING
			);
			return next && (linkOpener(next.kindName)?.(next.open) ?? null);
		});
		setLinkOpening(gate.current !== null);
		const wait = msUntilShowTimeout(gate.current, view);
		if (wait === null) {
			return;
		}
		const timer = setTimeout(() => setTimedOut((n) => n + 1), wait);
		return () => clearTimeout(timer);
	}, [stored, openable, timedOut, pathname, uncovered, isPresented, kinds]);

	// biome-ignore lint/plugin/no-unreasoned-effect: nothing is opening once the opener is gone (they signed out).
	useEffect(() => () => setLinkOpening(false), []);

	return null;
}
