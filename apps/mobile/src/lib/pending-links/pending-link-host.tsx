import { useEffect } from "react";
import { type LinkOpener, setLinkOpener } from "./link-openers";
import type { LinkKind } from "./pending-link-model";

interface Props {
	/** Its prompt may show now; a value opens either way. */
	canPrompt?: boolean;
	kind: LinkKind;
	/** Opens what the device kept: the kind's screen for a value, or its prompt. Stable. */
	onOpen: LinkOpener;
}

/**
 * Mounted while someone can open this kind of link. While it is, the kind's
 * links open directly (`+native-intent`), and `PendingLinksOpener` opens a
 * value kept while no one could, or else the kind's prompt once they've come
 * in. Unmounted, the kind's links wait.
 */
export function PendingLinkHost({ canPrompt, kind, onOpen }: Props) {
	// biome-ignore lint/plugin/no-unreasoned-effect: marks in the pending-link store that this kind opens while mounted, and how.
	useEffect(() => {
		setLinkOpener(kind, onOpen, canPrompt);
		return () => setLinkOpener(kind, null);
	}, [canPrompt, kind, onOpen]);

	return null;
}
