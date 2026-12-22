import { create } from "zustand";
import type { LinkKind, PendingOpen } from "./pending-link-model";

/**
 * Opens what the device kept for a kind: its screen for a value, or its
 * prompt. Returns the pathname of the screen it opens, which the opener
 * watches to know when it has shown and gone.
 */
export type LinkOpener = (open: PendingOpen) => string;

type Openers = Readonly<Partial<Record<string, LinkOpener>>>;

/**
 * The kinds someone can open now, by name: those whose host is mounted, with
 * how each opens. Not stored: every launch starts without.
 */
const useLinkOpeners = create<Openers>(() => ({}));

/** A kind's host mounts with its opener, and unmounts with null. */
export function setLinkOpener(kind: LinkKind, opener: LinkOpener | null) {
	useLinkOpeners.setState((openers) => {
		const others = Object.entries(openers).filter(
			([name]) => name !== kind.name
		);
		return Object.fromEntries(
			opener ? [...others, [kind.name, opener]] : others
		);
	}, true);
}

export const linkOpener = (kindName: string): LinkOpener | undefined =>
	useLinkOpeners.getState()[kindName];

/** Whether any kind can open now: someone is signed in and past onboarding. */
export const anyLinkOpener = (): boolean =>
	Object.keys(useLinkOpeners.getState()).length > 0;

/** Re-renders when a kind's host mounts or unmounts. */
export const useOpenableKinds = () => useLinkOpeners();

/** Tests only. */
export const clearLinkOpeners = () => useLinkOpeners.setState({}, true);
