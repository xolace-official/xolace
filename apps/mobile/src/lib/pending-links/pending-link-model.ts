/**
 * A kind of link that can wait on the device until someone can open it: a gift
 * (#1027) today. Each kind reads its own links and Play install referrers; the
 * shared code keeps what they carry through sign-in, signup, onboarding and the
 * app lock, and reads the referrer once for every kind.
 */
export interface LinkKind {
	/** The value an incoming link carries, normalized; undefined for any other link. */
	readonly fromLink: (path: string) => string | undefined;
	/** The value in Play's install referrer; undefined for an organic install or another kind's. */
	readonly fromReferrer: (referrer: string) => string | undefined;
	/** Keys the kind's kept value on the device: never rename one, it would be lost. */
	readonly name: string;
	/** Where an incoming link opens it now, for `+native-intent`. */
	readonly openPath: (value: string) => string;
}

/**
 * Where a kept value came from: a link the app opened, Play's install referrer,
 * the iOS Paste button, or a code typed in. A kit's install `source` reads it.
 */
export type LinkOrigin = "link" | "referrer" | "paste" | "typed";

const ORIGINS: readonly LinkOrigin[] = ["link", "referrer", "paste", "typed"];

export const isLinkOrigin = (value: unknown): value is LinkOrigin =>
	ORIGINS.includes(value as LinkOrigin);

/** What the device holds for one link kind, between a link and its screen. */
export interface KeptLink {
	/**
	 * A link or a typed value of this kind came first: newer than Play's install
	 * referrer, so the referrer's value of this kind is dropped. Other kinds keep theirs.
	 */
	newerThanReferrer: boolean;
	/** Where the kept value came from; meaningless while none is kept. */
	origin: LinkOrigin;
	/** Ask for one once, onboarding having just finished with none kept. */
	promptDue: boolean;
	value: string | null;
}

export const NOTHING_KEPT: KeptLink = {
	newerThanReferrer: false,
	origin: "link",
	promptDue: false,
	value: null,
};

/** Where `+native-intent` sends an incoming link, and what it keeps or opens. */
export type LinkRoute =
	| { path: string }
	| { keep: string; kind: string; path: string }
	| { opened: string; path: string };

/** A link whose kind can't open it now waits at the app's start. */
const START = "/";

/**
 * The first kind that reads the link opens it when that kind can open now.
 * Otherwise its value is kept on the device and the link opens the app's start,
 * so sign-in, signup and onboarding run first. Every other link passes untouched.
 */
export function linkRoute(
	kinds: readonly LinkKind[],
	path: string,
	canOpen: (kindName: string) => boolean
): LinkRoute {
	for (const kind of kinds) {
		const value = kind.fromLink(path);
		if (value !== undefined) {
			return canOpen(kind.name)
				? { opened: kind.name, path: kind.openPath(value) }
				: { keep: value, kind: kind.name, path: START };
		}
	}
	return { path };
}

/** The kind and value Play's install referrer carries, if any kind reads it. */
export function referrerLink(
	kinds: readonly LinkKind[],
	referrer: string | null
): { kind: string; value: string } | undefined {
	for (const kind of kinds) {
		const value = kind.fromReferrer(referrer ?? "");
		if (value !== undefined) {
			return { kind: kind.name, value };
		}
	}
}

export type PendingOpen =
	| { origin: LinkOrigin; type: "link"; value: string }
	| { type: "prompt" };

/**
 * What a kind's host opens once it can: the kept value, else the prompt once
 * onboarding just finished, else nothing.
 */
export function pendingOpen({
	origin,
	promptDue,
	value,
}: Pick<KeptLink, "origin" | "promptDue" | "value">): PendingOpen | null {
	if (value !== null) {
		return { origin, type: "link", value };
	}
	return promptDue ? { type: "prompt" } : null;
}

export const decodedPart = (part: string) => {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
};

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `<prefix>_<value>` in Play's install referrer, alone or as one campaign
 * parameter's value: a site's store button passes `referrer=<prefix>_<value>`,
 * so an install from that page knows what it came for. Raw, not normalized.
 */
export function referrerValue(
	referrer: string,
	prefix: string
): string | undefined {
	const pattern = new RegExp(
		`(?:^|[&=?\\s])${escaped(prefix)}_([a-z0-9-]+)(?=$|[&\\s])`,
		"i"
	);
	return pattern.exec(decodedPart(referrer))?.[1];
}

/**
 * May the opener open a kept link now? Nothing covers the app, it's past the
 * landing hand-off ("/", so it opens over Today, not under it), no sheet is up,
 * and it isn't still where it last opened one: that screen hasn't shown yet,
 * and the next waits until it has shown and gone.
 */
export function mayOpenLink({
	openedAt,
	pathname,
	presented,
	uncovered,
}: {
	openedAt: string | null;
	pathname: string;
	presented: boolean;
	uncovered: boolean;
}): boolean {
	return uncovered && pathname !== "/" && !presented && pathname !== openedAt;
}
