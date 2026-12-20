import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { useShallow } from "zustand/react/shallow";
import { zustandJSONStorage } from "@/lib/storage/unified-storage";
import {
	type KeptLink,
	type LinkKind,
	type LinkOrigin,
	linkRoute,
	NOTHING_KEPT,
	type PendingOpen,
	pendingOpen,
	referrerLink,
} from "./pending-link-model";
import { type Stored, storedForEveryBundle, validStored } from "./stored-links";

const EMPTY: Stored = { installReferrerRead: false, kept: {} };

/**
 * What each link kind keeps between a link (or the referrer, or a typed value)
 * and its screen. On the device, not the account: whoever signs in on it next
 * opens it. Read synchronously, so `+native-intent` can keep a value before the
 * app has rendered.
 */
const usePendingLinks = create<Stored>()(
	persist((): Stored => EMPTY, {
		// Reads gifts-only data too (`validStored`), and writes it beside the kinds
		// (`storedForEveryBundle`). Same version, so a rolled-back bundle reads it.
		merge: (stored, current) => ({ ...current, ...validStored(stored) }),
		// Named when gifts were the one kind; kept so what a device holds survives.
		name: "xolace-pending-gift",
		partialize: storedForEveryBundle,
		storage: createJSONStorage(() => zustandJSONStorage),
		version: 1,
	})
);

const keptOf = (state: Stored, kindName: string): KeptLink =>
	state.kept[kindName] ?? NOTHING_KEPT;

const withKept = (
	state: Stored,
	kindName: string,
	change: Partial<KeptLink>
): Stored["kept"] => ({
	...state.kept,
	[kindName]: { ...keptOf(state, kindName), ...change },
});

const setKept = (kindName: string, change: Partial<KeptLink>) =>
	usePendingLinks.setState((state) => ({
		kept: withKept(state, kindName, change),
	}));

/**
 * A link or a typed value: newer than Play's install referrer, so the
 * referrer's value of this kind, read or still being read, is dropped.
 */
const setNewest = (kindName: string, change: Partial<KeptLink>) =>
	setKept(kindName, { ...change, newerThanReferrer: true });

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
	const route = linkRoute(
		kinds,
		path,
		(kindName) => !held && canOpen.has(kindName)
	);
	if ("keep" in route) {
		setNewest(route.kind, { origin: "link", value: route.keep });
	} else if ("opened" in route) {
		setNewest(route.opened, NOTHING_KEPT);
	}
	return route.path;
}

/**
 * A kind's screen opens now, for a link or a typed value: the newest, so an
 * older kept value, the prompt and a referrer read still under way are
 * dropped, and none opens after it.
 */
export function noteLinkOpened(kind: LinkKind) {
	setNewest(kind.name, NOTHING_KEPT);
}

/**
 * Keeps a value to open once someone can, from where it came (a typed code,
 * the Paste button); a newer value replaces an older one.
 */
export function keepLink(
	kind: LinkKind,
	value: string,
	origin: Exclude<LinkOrigin, "referrer">
) {
	setNewest(kind.name, { origin, value });
}

/** Has this install's Play referrer been read yet? Once per install, for every kind. */
export const referrerUnread = () =>
	!usePendingLinks.getState().installReferrerRead;

const awaits = (state: Stored, kindName: string, os: string) =>
	os === "android" &&
	!state.installReferrerRead &&
	!keptOf(state, kindName).newerThanReferrer;

/**
 * Must this kind's host wait for Play's install referrer before opening
 * anything? Android only, until it's read or a newer value of this kind came
 * first: an install from a link's page then opens that link first, never after
 * a prompt or a second time.
 */
export const awaitsReferrer = (kind: LinkKind, os: string) =>
	awaits(usePendingLinks.getState(), kind.name, os);

/**
 * Notes Play's install referrer as read, keeping the value of the kind that
 * reads it, unless a link or a typed value of that kind came first (the newer
 * intent), even one that opened straight away and kept nothing.
 */
export function keepReferrerLink(
	kinds: readonly LinkKind[],
	referrer: string | null
) {
	if (!referrerUnread()) {
		return;
	}
	const found = referrerLink(kinds, referrer);
	usePendingLinks.setState((state) => ({
		installReferrerRead: true,
		kept:
			found && !keptOf(state, found.kind).newerThanReferrer
				? withKept(state, found.kind, {
						origin: "referrer",
						value: found.value,
					})
				: state.kept,
	}));
}

/** Onboarding is under way: prompt for this kind once it finishes. */
export function noteLinkPromptDue(kind: LinkKind) {
	setKept(kind.name, { promptDue: true });
}

/** What this kind's host opens now; hands it over and forgets it. */
export function takePendingLink(kind: LinkKind): PendingOpen | null {
	const open = pendingOpen(keptOf(usePendingLinks.getState(), kind.name));
	if (open !== null) {
		setKept(kind.name, { promptDue: false, value: null });
	}
	return open;
}

/** A kind's kept value, its prompt and its wait for the referrer, so its host re-runs on each. */
export const usePendingLinkState = (kind: LinkKind, os: string) =>
	usePendingLinks(
		useShallow((state) => {
			const { promptDue, value } = keptOf(state, kind.name);
			return { awaitsReferrer: awaits(state, kind.name, os), promptDue, value };
		})
	);

/** Tests only. */
export function resetPendingLinksForTest() {
	canOpen.clear();
	usePendingLinks.setState(EMPTY);
}
