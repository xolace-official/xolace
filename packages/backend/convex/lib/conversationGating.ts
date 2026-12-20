import type { Doc, Id } from "../_generated/dataModel";

type Conversation = Doc<"xolacer_conversations">;
type ClosedReason = Conversation["closedReason"];

export type BlockPlanRow = Pick<
	Conversation,
	"_id" | "streamChannelId" | "closedReason"
>;
type RatingInputs = Pick<
	Conversation,
	"closedReason" | "acceptedAt" | "lastMessageAt" | "messageCount"
>;

/**
 * A block applies to the person, so both role-orderings are planned together:
 * every row the pair holds closes, and every channel those rows carry freezes.
 *
 * - `noop` — either direction is already blocked.
 * - `channelsToFreeze` — empty for a still-`requested` row, which has no Stream
 *   channel yet: only the row is written. Freezing is what actually stops a
 *   message; the client holds its own Stream token, so a Convex read gate only
 *   decides what the UI shows.
 */
export function planBlock(pair: {
	forward: BlockPlanRow | null | undefined;
	reverse: BlockPlanRow | null | undefined;
}): {
	noop: boolean;
	channelsToFreeze: string[];
	rowsToClose: Id<"xolacer_conversations">[];
} {
	if (isPairBlocked(pair.forward, pair.reverse)) {
		return { channelsToFreeze: [], noop: true, rowsToClose: [] };
	}
	const rows = [pair.forward, pair.reverse].filter((row): row is BlockPlanRow =>
		Boolean(row)
	);
	return {
		channelsToFreeze: rows
			.map((row) => row.streamChannelId)
			.filter((id): id is string => Boolean(id)),
		noop: false,
		rowsToClose: rows.map((row) => row._id),
	};
}

export function isBlocked(closedReason: ClosedReason): boolean {
	return closedReason === "blocked";
}

/**
 * Is either direction of this pair blocked? Either argument is absent when that
 * direction was never opened.
 */
export function isPairBlocked(
	forward: Pick<Conversation, "closedReason"> | null | undefined,
	reverse: Pick<Conversation, "closedReason"> | null | undefined
): boolean {
	return isBlocked(forward?.closedReason) || isBlocked(reverse?.closedReason);
}

/**
 * May this row tell one participant whether the other is in the app right now?
 * Only while there is something to act on: a request awaiting an answer, or an
 * open thread.
 */
export function presenceDisclosed(status: Conversation["status"]): boolean {
	return status === "requested" || status === "open";
}

/** How long a request waits for an answer before the sweep closes it. */
export const REQUEST_EXPIRY_MS = 48 * 60 * 60 * 1000;

/** Has this request waited past the span? */
export function hasRequestExpired(requestedAt: number, now: number): boolean {
	return now - requestedAt >= REQUEST_EXPIRY_MS;
}

/**
 * How long a declined pair waits before the seeker may ask that xolacer again.
 * Per pair, and for a decline only. An expiry carries no cooldown at all.
 */
export const DECLINE_COOLDOWN_MS = 24 * 60 * 60 * 1000;

type CooldownInputs = Pick<
	Conversation,
	"status" | "closedReason" | "declinedAt"
>;

/**
 * When this pair may request again, or undefined if they may now. A row with no
 * stamp predates the field and waits for nothing.
 */
export function declineCooldownUntil(
	conversation: CooldownInputs | null | undefined,
	now: number
): number | undefined {
	if (conversation?.status !== "closed") {
		return undefined;
	}
	if (conversation.closedReason !== "declined") {
		return undefined;
	}
	if (!conversation.declinedAt) {
		return undefined;
	}
	const until = conversation.declinedAt + DECLINE_COOLDOWN_MS;
	return until > now ? until : undefined;
}

/** Has this party used up their simultaneously-open conversations? */
export function isAtOpenCap(openCount: number, cap: number): boolean {
	return openCount >= cap;
}

export function hasRealExchange(conversation: RatingInputs): boolean {
	return Boolean(
		conversation.acceptedAt &&
			conversation.lastMessageAt &&
			conversation.lastMessageAt > conversation.acceptedAt
	);
}

/** How many messages a conversation has to carry before it can be scored. */
export const MIN_MESSAGES_TO_RATE = 15;

/**
 * May this participant rate this conversation? A xolacer never rates the
 * people who come to them, nothing is rateable before a real exchange, and a
 * blocked conversation is never rateable by anyone.
 *
 * `messageCount` is absent on rows written before the counter existed and is
 * read as 0: those conversations become rateable after 15 further messages
 * rather than being backfilled.
 */
export function canRate(
	conversation: RatingInputs,
	role: "user" | "xolacer"
): boolean {
	return (
		role === "user" &&
		!isBlocked(conversation.closedReason) &&
		hasRealExchange(conversation) &&
		(conversation.messageCount ?? 0) >= MIN_MESSAGES_TO_RATE
	);
}

type ArchiveInputs = Pick<
	Conversation,
	| "archivedByUserAt"
	| "archivedByXolacerAt"
	| "requestedAt"
	| "acceptedAt"
	| "declinedAt"
	| "lastMessageAt"
>;

/**
 * Is this row hidden from this party's list right now? Archive is per-side and
 * computed at read time: the stamp records when they hid it, and anything that
 * happened after the stamp un-hides it.
 */
export function isArchivedFor(
	conversation: ArchiveInputs,
	role: "user" | "xolacer",
	_now?: number
): boolean {
	const archivedAt =
		role === "user"
			? conversation.archivedByUserAt
			: conversation.archivedByXolacerAt;
	if (!archivedAt) {
		return false;
	}
	const activity = Math.max(
		conversation.requestedAt,
		conversation.acceptedAt ?? 0,
		conversation.declinedAt ?? 0,
		conversation.lastMessageAt ?? 0
	);
	return activity <= archivedAt;
}

/** May this party wrap this conversation up early? */
export function canManualRest(
	conversation: Pick<Conversation, "status">,
	role: "user" | "xolacer"
): boolean {
	return role === "xolacer" && conversation.status === "open";
}

/**
 * May this row be deleted at all? Only the two request-stage outcomes that
 * never reached `acceptRequest`.
 */
export function canDelete(
	conversation: Pick<Conversation, "status" | "closedReason">
): boolean {
	return (
		conversation.status === "closed" &&
		(conversation.closedReason === "declined" ||
			conversation.closedReason === "expired")
	);
}

/** Is nobody left who can still see this row? */
export function bothPartiesDeleted(
	conversation: Pick<Conversation, "deletedByUser" | "deletedByXolacer">
): boolean {
	return Boolean(conversation.deletedByUser && conversation.deletedByXolacer);
}
