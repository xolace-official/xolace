import { keptOf, setKept, usePendingLinks } from "./link-store";
import type { LinkKind } from "./pending-link-model";

// Asking for a link nobody opened: a gift's code after onboarding (#1027), a
// kit's link after a sign-in (#1242). `takeNextPendingLink` shows what's due.

/** Someone is on their way in: prompt for this kind once they land. */
export function noteLinkPromptDue(kind: LinkKind) {
	setKept(kind.name, { promptDue: true });
}

/** It can't be asked for where they landed, so it isn't asked for later either. */
export function dropLinkPrompt(kind: LinkKind) {
	setKept(kind.name, { promptDue: false });
}

/** They land with nothing asked: the test sign-in, past onboarding (`xolace://e2e-sign-in`). */
export function dropLinkPrompts() {
	for (const name of Object.keys(usePendingLinks.getState().kept)) {
		setKept(name, { promptDue: false });
	}
}

/** They were asked for one, which some kinds do once per install. */
export function noteLinkAsked(kind: LinkKind) {
	setKept(kind.name, { asked: true, promptDue: false });
}

/**
 * For a kind asked for once per install: not asked yet, and none waits or ever
 * came. One that came by Play's referrer and was opened isn't known here, so
 * this is for iPhones.
 */
export function mayAskForLink(kind: LinkKind): boolean {
	const kept = keptOf(usePendingLinks.getState(), kind.name);
	return !(kept.asked || kept.newerThanReferrer) && kept.value === null;
}

/** Re-renders when this kind's prompt becomes due, or no longer is. */
export const useLinkPromptDue = (kind: LinkKind): boolean =>
	usePendingLinks((state) => keptOf(state, kind.name).promptDue);
