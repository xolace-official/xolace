import { create } from "zustand";
import type { LinkKind, PendingOpen } from "./pending-link-model";

/**
 * Opens what the device kept for a kind: its screen for a value, or its
 * prompt. Returns the pathname of the screen it opens, which the opener
 * watches to know when it has shown and gone.
 */
export type LinkOpener = (open: PendingOpen) => string;

interface MountedKind {
	canPrompt: boolean;
	open: LinkOpener;
}

type Openers = Readonly<Partial<Record<string, MountedKind>>>;

/**
 * The kinds someone can open now, by name: those whose host is mounted, with
 * how each opens. Not stored: every launch starts without.
 */
const useLinkOpeners = create<Openers>(() => ({}));

/**
 * A kind's host mounts with its opener, and unmounts with null. Without
 * `canPrompt` it opens values, and a prompt that's due waits.
 */
export function setLinkOpener(
	kind: LinkKind,
	opener: LinkOpener | null,
	canPrompt = true
) {
	useLinkOpeners.setState((openers) => {
		const others = Object.entries(openers).filter(
			([name]) => name !== kind.name
		);
		return Object.fromEntries(
			opener ? [...others, [kind.name, { canPrompt, open: opener }]] : others
		);
	}, true);
}

export const linkOpener = (kindName: string): LinkOpener | undefined =>
	useLinkOpeners.getState()[kindName]?.open;

export const canPromptFor = (kindName: string): boolean =>
	useLinkOpeners.getState()[kindName]?.canPrompt === true;

/** Whether any kind can open now: someone is signed in and past onboarding. */
export const anyLinkOpener = (): boolean =>
	Object.keys(useLinkOpeners.getState()).length > 0;

/** Re-renders when a kind's host mounts or unmounts. */
export const useOpenableKinds = () => useLinkOpeners();

/** The opener sent someone to a screen that hasn't shown and gone yet (`openerStep`). */
const useOpening = create<{ opening: boolean }>(() => ({ opening: false }));

export const setLinkOpening = (opening: boolean) =>
	useOpening.setState({ opening });

export const useLinkOpening = (): boolean => useOpening((s) => s.opening);

/** Tests only. */
export const clearLinkOpeners = () => {
	useLinkOpeners.setState({}, true);
	setLinkOpening(false);
};
