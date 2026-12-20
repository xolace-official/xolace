import { usePathname } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import { useOpenableKinds } from "./link-openers";
import { msUntilShowTimeout, type OpenGate } from "./open-gate";
import { openNextLink } from "./open-next-link";
import type { LinkKind } from "./pending-link-model";
import { usePendingLinksChanged } from "./pending-links";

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
 * at a time, in `kinds` order (`openNextLink`): the next waits until the first
 * one's screen, sheet or pushed page, has shown and gone. On Android each kind
 * first waits for the install referrer (`LinkReferrerHost`).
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
		const now = Date.now();
		gate.current = openNextLink(
			gate.current,
			{ now, pathname, presented: isPresented(pathname), uncovered },
			kinds,
			Platform.OS
		);
		const wait = msUntilShowTimeout(gate.current, now);
		if (wait === null) {
			return;
		}
		const timer = setTimeout(() => setTimedOut((n) => n + 1), wait);
		return () => clearTimeout(timer);
	}, [stored, openable, timedOut, pathname, uncovered, isPresented, kinds]);

	return null;
}
