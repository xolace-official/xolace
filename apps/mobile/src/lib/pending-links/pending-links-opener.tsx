import { usePathname } from "expo-router";
import { useEffect, useRef } from "react";
import { Platform } from "react-native";
import { linkOpener, useOpenableKinds } from "./link-openers";
import { type LinkKind, mayOpenLink } from "./pending-link-model";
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
 * at a time, in `kinds` order, so two sheets never stack: the next waits until
 * the first one's screen has shown and gone. On Android each kind first waits
 * for the install referrer (`LinkReferrerHost`).
 */
export function PendingLinksOpener({ isPresented, kinds, uncovered }: Props) {
	const pathname = usePathname();
	const stored = usePendingLinksChanged();
	const openable = useOpenableKinds();
	/** Where the last one opened from, until the app leaves it for its screen. */
	const openedAt = useRef<string | null>(null);

	// biome-ignore lint/correctness/useExhaustiveDependencies: stored and openable are triggers: look again once a value is kept, the referrer read, or a kind's host mounts.
	// biome-ignore lint/plugin/no-unreasoned-effect: opens a kept link (expo-router) once nothing covers the app.
	useEffect(() => {
		if (openedAt.current !== pathname) {
			openedAt.current = null;
		}
		const presented = isPresented(pathname);
		if (
			!mayOpenLink({
				openedAt: openedAt.current,
				pathname,
				presented,
				uncovered,
			})
		) {
			return;
		}
		const next = takeNextPendingLink(kinds, Platform.OS);
		if (next !== null) {
			openedAt.current = pathname;
			linkOpener(next.kindName)?.(next.open);
		}
	}, [stored, openable, pathname, uncovered, isPresented, kinds]);

	return null;
}
