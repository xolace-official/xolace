import {
	anyLinkOpener,
	canPromptFor,
	clearLinkOpeners,
	linkOpener,
	useLinkOpening,
} from "./link-openers";
import {
	emptyLinkStore,
	keptOf,
	setKept,
	usePendingLinks,
	withKept,
} from "./link-store";
import {
	type KeptLink,
	type LinkKind,
	type LinkOrigin,
	linkRoute,
	type PendingOpen,
	pendingOpen,
	referrerLink,
} from "./pending-link-model";
import type { Stored } from "./stored-links";

/** Nothing left to open or ask for; that it was asked for stays. */
const OPENED = { promptDue: false, value: null } as const;

/**
 * A link or a typed value: newer than Play's install referrer, so the
 * referrer's value of this kind, read or still being read, is dropped.
 */
const setNewest = (kindName: string, change: Partial<KeptLink>) =>
	setKept(kindName, { ...change, newerThanReferrer: true });

/**
 * `+native-intent`: where an incoming link goes, keeping its value for later,
 * or noting it opens now. While the app lock holds navigation the value is
 * kept too, and its host opens it after unlock. Null leaves the screen as it
 * is: someone is in the app, and this kind can't open yet (a kit under the
 * safeguard), so the link waits without closing what they're doing.
 */
export function routeKeepingLinks(
	kinds: readonly LinkKind[],
	path: string,
	held = false
): string | null {
	const route = linkRoute(
		kinds,
		path,
		(kindName) => !held && linkOpener(kindName) !== undefined
	);
	if ("keep" in route) {
		setNewest(route.kind, { origin: "link", value: route.keep });
		if (!held && anyLinkOpener()) {
			return null;
		}
	} else if ("opened" in route) {
		setNewest(route.opened, OPENED);
	}
	return route.path;
}

/**
 * A kind's screen opens now, for a link or a typed value: the newest, so an
 * older kept value, the prompt and a referrer read still under way are
 * dropped, and none opens after it.
 */
export function noteLinkOpened(kind: LinkKind) {
	setNewest(kind.name, OPENED);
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

/** What this kind's host opens now; hands it over and forgets it. */
export function takePendingLink(kind: LinkKind): PendingOpen | null {
	const open = pendingOpen(keptOf(usePendingLinks.getState(), kind.name));
	if (open !== null) {
		setKept(kind.name, OPENED);
	}
	return open;
}

/**
 * The next thing to open, and forgets it: the first kind, in `kinds` order,
 * that kept a value, whose host is mounted and that isn't waiting for the
 * install referrer. With no value kept for any kind, the first prompt due that
 * its host can show, and only on the landing: someone who came by a link gets
 * what they came for first, and no prompt over what they open from it. One at a
 * time; the opener asks again once its screen has gone.
 */
export function takeNextPendingLink(
	kinds: readonly LinkKind[],
	os: string,
	landed: boolean
): { kindName: string; open: PendingOpen } | null {
	const state = usePendingLinks.getState();
	const hasValue = (kind: LinkKind) => keptOf(state, kind.name).value !== null;
	const openable = kinds.filter(
		(kind) =>
			linkOpener(kind.name) !== undefined && !awaits(state, kind.name, os)
	);
	const promptable = landed && !kinds.some(hasValue) ? openable : [];
	const next =
		openable.find(hasValue) ??
		promptable.find(
			(kind) => canPromptFor(kind.name) && keptOf(state, kind.name).promptDue
		);
	const open = next ? takePendingLink(next) : null;
	return next && open ? { kindName: next.name, open } : null;
}

/** Re-renders on any change to what the device keeps, so the opener looks again. */
export const usePendingLinksChanged = () => usePendingLinks();

/**
 * Whether a link, or the prompt for one, comes before anything else that shows
 * by itself: one waits, or the screen the opener sent them to hasn't gone yet.
 */
export function useLinkOpensFirst(kinds: readonly LinkKind[]): boolean {
	const opening = useLinkOpening();
	const waits = usePendingLinks((state) =>
		kinds.some((kind) => pendingOpen(keptOf(state, kind.name)) !== null)
	);
	return opening || waits;
}

/** Tests only. */
export function resetPendingLinksForTest() {
	clearLinkOpeners();
	emptyLinkStore();
}
