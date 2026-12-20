import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	type KeptLink,
	type LinkKind,
	linkRoute,
	NOTHING_KEPT,
	type PendingOpen,
	pendingOpen,
	referrerLink,
} from "./pending-link-model";
import { type Stored, validStored } from "./stored-links";

const EMPTY: Stored = { kept: {}, referrerRead: false };

/**
 * What each link kind keeps between a link (or the referrer, or a typed value)
 * and its screen. On the device, not the account: whoever signs in on it next
 * opens it. Read synchronously, so `+native-intent` can keep a value before the
 * app has rendered.
 */
const usePendingLinks = create<Stored>()(
	persist((): Stored => EMPTY, {
		merge: (stored, current) => ({ ...current, ...validStored(stored) }),
		migrate: (stored) => validStored(stored) as Stored,
		// Named when gifts were the one kind; kept so what a device holds survives.
		name: "xolace-pending-gift",
		storage: createJSONStorage(() => zustandJSONStorage),
		version: 2,
	})
);

const keptOf = (state: Stored, kind: string): KeptLink =>
	state.kept[kind] ?? NOTHING_KEPT;

const setKept = (kind: string, change: Partial<KeptLink>, read?: true) =>
	usePendingLinks.setState((state) => ({
		kept: { ...state.kept, [kind]: { ...keptOf(state, kind), ...change } },
		...(read && { referrerRead: true }),
	}));

/**
 * The kinds whose host is mounted: someone who can open them is in the app.
 * Not stored: every launch starts without.
 */
const canOpen = new Set<string>();

export function setCanOpen(kind: LinkKind, value: boolean) {
	if (value) {
		canOpen.add(kind.name);
	} else {
		canOpen.delete(kind.name);
	}
}

/**
 * `+native-intent`: where an incoming link goes, keeping its value for later,
 * or noting it opens now. While the app lock holds navigation the value is
 * kept too, and its host opens it after unlock.
 */
export function routeKeepingLinks(
	kinds: readonly LinkKind[],
	path: string,
	held = false
): string {
	const route = linkRoute(kinds, path, (kind) => !held && canOpen.has(kind));
	if ("keep" in route) {
		setKept(route.kind, { value: route.keep }, true);
	} else if ("opened" in route) {
		setKept(route.opened, NOTHING_KEPT, true);
	}
	return route.path;
}

/**
 * A kind's screen opens now, for a link or a typed value: the newest, so an
 * older kept value, the prompt and a referrer read still under way are
 * dropped, and none opens after it.
 */
export function noteLinkOpened(kind: LinkKind) {
	setKept(kind.name, NOTHING_KEPT, true);
}

/**
 * Keeps a value to open once someone can; a newer value replaces an older one.
 * A link or a typed value is newer than Play's install referrer, so the
 * referrer counts as read: one still being read is dropped when it lands.
 */
export function keepLink(kind: LinkKind, value: string) {
	setKept(kind.name, { value }, true);
}

/** Has this install's Play referrer been read yet? Once per install, for every kind. */
export const referrerUnread = () => !usePendingLinks.getState().referrerRead;

/**
 * Must a host wait for Play's install referrer before opening anything?
 * Android only, until it's read: an install from a link's page then opens that
 * link first, never after a prompt or a second time.
 */
export const awaitsReferrer = (os: string) =>
	os === "android" && referrerUnread();

/**
 * Notes Play's install referrer as read, keeping the value of the kind that
 * reads it. Ignored once a link or a typed value came first (the newer intent),
 * even one that opened straight away and kept nothing.
 */
export function keepReferrerLink(
	kinds: readonly LinkKind[],
	referrer: string | null
) {
	if (!referrerUnread()) {
		return;
	}
	const found = referrerLink(kinds, referrer);
	if (found) {
		setKept(found.kind, { value: found.value }, true);
	} else {
		usePendingLinks.setState({ referrerRead: true });
	}
}

/** Onboarding is under way: prompt for this kind once it finishes. */
export function notePromptDue(kind: LinkKind) {
	setKept(kind.name, { promptDue: true });
}

/** What this kind's host opens now; hands it over and forgets it. */
export function takePendingLink(kind: LinkKind): PendingOpen | null {
	const open = pendingOpen(keptOf(usePendingLinks.getState(), kind.name));
	if (open !== null) {
		setKept(kind.name, NOTHING_KEPT);
	}
	return open;
}

/** A kind's kept value, its prompt and the referrer read, so its host re-runs on each. */
export const usePendingLinkState = (kind: LinkKind) =>
	usePendingLinks(
		useShallow((state) => {
			const { promptDue, value } = keptOf(state, kind.name);
			return { promptDue, referrerRead: state.referrerRead, value };
		})
	);

/** Tests only. */
export function resetPendingLinksForTest(stored: Stored = EMPTY) {
	canOpen.clear();
	usePendingLinks.setState(stored);
}
