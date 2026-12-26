/** A Convex id in a path, never one of its named screens ("make", "compose"). */
const ID = "[a-z0-9]{20,}";

const MASKED: readonly { pattern: RegExp; name: string }[] = [
	// Which kit someone opened, or whose piece plays in it, is never reported (#1239).
	{ name: "/kits/[kitId]", pattern: new RegExp(`^/kits/${ID}/?$`) },
	// A share link's id opens the kit for anyone who has it (#1240).
	{ name: "/kit/[shareId]", pattern: /^\/kit\/[^/]+\/?$/ },
	{ name: "/pieces/[id]", pattern: new RegExp(`^/pieces/${ID}/?$`) },
	{
		name: "/saved-chats/[conversationId]",
		pattern: /^\/saved-chats\/[^/]+\/?$/,
	},
	{ name: "/letters/read/[id]", pattern: /^\/letters\/read\/[^/]+\/?$/ },
];

/** Reporting a kit is never sent to PostHog, not even that the sheet opened (#1247). */
const UNSENT = /^\/kits\/report\/?$/;

/** A screen as PostHog is told of it; null for one it's told nothing of. */
export function screenName(pathname: string): string | null {
	if (UNSENT.test(pathname)) {
		return null;
	}
	return MASKED.find((m) => m.pattern.test(pathname))?.name ?? pathname;
}

export const OBSERVE_FILTERED_PARAMS: readonly string[] = [
	"q",
	"id",
	"kitId",
	"shareId",
	"installId",
	"itemKey",
	"conversationId",
];
