import { useEffect } from "react";
import { type LinkOpener, setLinkOpener } from "./link-openers";
import type { LinkKind } from "./pending-link-model";

interface Props {
	kind: LinkKind;
	/** Opens what the device kept: the kind's screen for a value, or its prompt. Stable. */
	onOpen: LinkOpener;
}

/**
 * Mounted while someone can open this kind of link. While it is, the kind's
 * links open directly (`+native-intent`), and `PendingLinksOpener` opens a
 * value kept while no one could, or else the kind's prompt once after
 * onboarding. Unmounted, the kind's links wait.
 */
export function PendingLinkHost({ kind, onOpen }: Props) {
	// biome-ignore lint/plugin/no-unreasoned-effect: marks in the pending-link store that this kind opens while mounted, and how.
	useEffect(() => {
		setLinkOpener(kind, onOpen);
		return () => setLinkOpener(kind, null);
	}, [kind, onOpen]);

	return null;
}
