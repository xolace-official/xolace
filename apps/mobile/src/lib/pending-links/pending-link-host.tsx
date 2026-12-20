import { usePathname } from "expo-router";
import { useEffect } from "react";
import { Platform } from "react-native";
import type { LinkKind, PendingOpen } from "./pending-link-model";
import {
	awaitsReferrer,
	setCanOpen,
	takePendingLink,
	usePendingLinkState,
} from "./pending-links";

interface Props {
	/** Is a sheet or modal up? What it opens waits for it to close. */
	isPresented: (pathname: string) => boolean;
	kind: LinkKind;
	/** Opens what the device kept: the kind's screen for a value, or its prompt. Stable. */
	onOpen: (open: PendingOpen) => void;
	/** Nothing covers the app: the launch cover has gone and the app lock is open. */
	uncovered: boolean;
}

/**
 * Mounted while someone can open this kind of link. While it is, the kind's
 * links open directly (`+native-intent`). When it mounts, after sign-in,
 * signup and onboarding, it opens a value kept while no one could, or else
 * the kind's prompt once after onboarding. On Android it first waits for the
 * install referrer (`LinkReferrerHost`).
 */
export function PendingLinkHost({
	isPresented,
	kind,
	onOpen,
	uncovered,
}: Props) {
	const pathname = usePathname();
	const { promptDue, referrerRead, value } = usePendingLinkState(kind);

	// biome-ignore lint/plugin/no-unreasoned-effect: marks in the pending-link store that this kind opens while mounted.
	useEffect(() => {
		setCanOpen(kind, true);
		return () => setCanOpen(kind, false);
	}, [kind]);

	// biome-ignore lint/correctness/useExhaustiveDependencies: value, promptDue and referrerRead are triggers: the store's fields re-run this once the referrer is read, or a value kept.
	// biome-ignore lint/plugin/no-unreasoned-effect: opens a kept link (expo-router) once nothing covers the app.
	useEffect(() => {
		// "/" is the landing hand-off to Today: open over Today, not under it.
		if (
			!uncovered ||
			pathname === "/" ||
			isPresented(pathname) ||
			awaitsReferrer(Platform.OS)
		) {
			return;
		}
		const open = takePendingLink(kind);
		if (open !== null) {
			onOpen(open);
		}
		// The store's fields re-run this once the referrer is read, or a value kept.
	}, [
		value,
		promptDue,
		referrerRead,
		uncovered,
		pathname,
		isPresented,
		kind,
		onOpen,
	]);

	return null;
}
