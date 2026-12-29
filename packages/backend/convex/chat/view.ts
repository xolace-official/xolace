import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { textOf } from "./core/timeline";
import {
	cardValidator,
	itemPartValidator,
	itemStateValidator,
	itemTypeValidator,
	type NotSentReason,
	notSentReasonValidator,
	timelineEventKindValidator,
} from "./validators";

/** Why a message wasn't sent, in Xolace's words, after "This message wasn't sent". */
const BLOCKED: Record<NotSentReason, string> = {
	// Read only once a ban is lifted: until then they have no chat to read it in.
	banned: "Chat was closed on your account before this could be sent.",
	contact_details:
		"Contact details can't be shared in chat, so everyone stays anonymous.",
	// Never says what in it was unclear: that would teach a way past the check.
	contact_unchecked:
		"We couldn't check this just now, and it may share contact details. Try again in a moment, or take them out.",
	ended: "The chat ended before this could be sent.",
	locked: "Xolace stopped messages in this chat before this could be sent.",
	minors: "It reads as sexual content about someone under 18.",
	other: "It could seriously hurt the person reading it.",
	resting: "The chat went to rest before this could be sent.",
	restricted:
		"You were stopped from sending messages before this could be sent.",
	sexual_content: "It reads as sexual content.",
	threat: "It reads as a threat.",
	violence: "It reads as a plan to hurt someone.",
};

const REMOVED = {
	deleted: "This message was deleted",
	hidden: "Removed by Xolace",
} as const;

/** Xolace's removal stands, whether or not its author deletes it too. */
function removedFrom({
	deletedAt,
	hidden,
}: Doc<"chat_items">): keyof typeof REMOVED | undefined {
	if (hidden) {
		return "hidden";
	}
	return deletedAt === undefined ? undefined : "deleted";
}

const blockedView = (reason: NotSentReason) => ({
	reason,
	text: BLOCKED[reason],
});
const blockedValidator = v.object({
	reason: notSentReasonValidator,
	text: v.string(),
});

/**
 * A timeline item as a member gets it: no profile ids, and never a staff member. Nor its `seq`:
 * a message held or blocked takes one, so the gap would tell the other person of it. The order
 * is the page's own. Nor how long the check held it (`releasedAt`).
 */
export const itemViewValidator = v.object({
	/**
	 * On a private card: when the item it stands beside was written, which places it still once
	 * another message has replaced that one.
	 */
	besideAt: v.optional(v.number()),
	/** On the viewer's own message that the check before delivery blocked. */
	blocked: v.optional(blockedValidator),
	/** On a card. Those for one member reach nobody else. */
	card: v.optional(cardValidator),
	/** The author's own key for retrying a send; only they get it back. */
	clientId: v.optional(v.string()),
	/**
	 * How many reacted to an announcement, in its thread: the most used emoji first, the viewer's
	 * own always among them, and all the `others` together. It follows a few seconds behind, but
	 * for what the viewer did. Absent when nobody did.
	 */
	counts: v.optional(
		v.object({
			others: v.number(),
			shown: v.array(
				v.object({ count: v.number(), emoji: v.string(), mine: v.boolean() })
			),
		})
	),
	createdAt: v.number(),
	/**
	 * On the viewer's own message, in a thread: their edit of it, which nobody else has or is told
	 * of. It is being checked, or was `blocked`.
	 */
	edit: v.optional(
		v.object({
			blocked: v.optional(blockedValidator),
			editId: v.id("chat_edits"),
			text: v.string(),
		})
	),
	/** What it says was changed after it was sent. */
	edited: v.optional(v.boolean()),
	event: v.optional(
		v.object({
			kind: timelineEventKindValidator,
			/** Nobody did it: a chat that rests for having gone quiet. */
			quiet: v.optional(v.boolean()),
		})
	),
	/** What to show for an item or part this build doesn't know. */
	fallbackText: v.string(),
	itemId: v.id("chat_items"),
	/**
	 * The viewer wrote this message, or did what this event says. Where a chat `ended`, no more is
	 * told: by an End or by a block, it is the same to whoever didn't do it.
	 */
	mine: v.boolean(),
	/**
	 * Its place in the order items were released, which the page's isn't: read up to the
	 * highest. Only a release takes one, so there is no gap where a message was blocked.
	 */
	ordinal: v.optional(v.number()),
	/** None on one that was `removed`. */
	parts: v.array(itemPartValidator),
	/**
	 * What this message is a reply to, as that is now. Null when it can't be shown to the viewer,
	 * whatever the reason. Absent on one that isn't a reply, and in a list of chats.
	 */
	quote: v.optional(
		v.union(
			v.null(),
			v.object({
				itemId: v.id("chat_items"),
				/** The viewer wrote the original. */
				mine: v.boolean(),
				/** Its start, when it is long. */
				text: v.string(),
			})
		)
	),
	/** One a person who reacted, the first to react first. Absent when nobody did, and in a list. */
	reactions: v.optional(
		v.array(v.object({ emoji: v.string(), mine: v.boolean() }))
	),
	/** Taken back by its author, or removed by Xolace: what it said is told to nobody. */
	removed: v.optional(v.union(v.literal("deleted"), v.literal("hidden"))),
	state: itemStateValidator,
	/** An announcement's, if it has one. */
	title: v.optional(v.string()),
	type: itemTypeValidator,
});

/** More than the few lines a quote or a notification shows. */
const START_CHARS = 300;
const characters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Cut between two characters as a person counts them, so never inside an emoji. */
export function startOf(text: string): string {
	if (text.length <= START_CHARS) {
		return text;
	}
	let start = "";
	for (const { segment } of characters.segment(text)) {
		if (start.length + segment.length > START_CHARS) {
			break;
		}
		start += segment;
	}
	return `${start}…`;
}

const quoteView = (
	original: Doc<"chat_items">,
	viewerId: Id<"emotional_profiles">
) => ({
	itemId: original._id,
	mine: original.authorProfileId === viewerId,
	text: startOf(textOf(original)),
});

const eventView = ({
	actorProfileId,
	kind,
}: NonNullable<Doc<"chat_items">["event"]>) => ({
	kind,
	quiet: (kind === "rested" && !actorProfileId) || undefined,
});

/** How many emoji one announcement shows. */
const SHOWN = 10;

function countsView(counts: { count: number; emoji: string; mine: boolean }[]) {
	const own = counts.findIndex(({ mine }) => mine);
	const shown =
		own < SHOWN
			? counts.slice(0, SHOWN)
			: [...counts.slice(0, SHOWN - 1), ...counts.slice(own, own + 1)];
	const all = [counts, shown].map((some) =>
		some.reduce((sum, { count }) => sum + count, 0)
	) as [number, number];
	return { others: all[0] - all[1], shown };
}

/** Never a message's own field: an older server filled it, and an edit doesn't change it. */
const fallbackOf = (item: Doc<"chat_items">) =>
	(item.type === "message" ? undefined : item.fallbackText) ?? textOf(item);

/**
 * With what a thread shows on the item: what it quotes, for this viewer (`core/quotes.ts`), and
 * its reactions (`core/reactions.ts`), or how many there are (`core/reactionTotals.ts`).
 */
export function itemView(
	item: Doc<"chat_items">,
	viewerId: Id<"emotional_profiles">,
	{
		counts = [],
		edit,
		quoted,
		reactions = [],
	}: {
		counts?: Parameters<typeof countsView>[0];
		edit?: Doc<"chat_edits">;
		quoted?: Doc<"chat_items"> | null;
		reactions?: Doc<"chat_reactions">[];
	} = {}
): Infer<typeof itemViewValidator> {
	const by = item.authorProfileId ?? item.event?.actorProfileId;
	const mine = by === viewerId;
	const { blockReason } = item;
	const removed = removedFrom(item);
	return {
		besideAt: item.besideAt,
		blocked: blockReason && blockedView(blockReason),
		card: item.card,
		clientId: mine ? item.clientId : undefined,
		counts: counts.length ? countsView(counts) : undefined,
		createdAt: item.createdAt,
		edit:
			edit && mine && !removed
				? {
						blocked: edit.blockReason && blockedView(edit.blockReason),
						editId: edit._id,
						text: textOf(edit),
					}
				: undefined,
		edited: (item.editedAt !== undefined && !removed) || undefined,
		event: item.event && eventView(item.event),
		fallbackText: removed ? REMOVED[removed] : fallbackOf(item),
		itemId: item._id,
		mine,
		ordinal: item.ordinal,
		parts: removed ? [] : item.parts,
		quote: removed ? undefined : quoted && quoteView(quoted, viewerId),
		reactions: reactions.length
			? reactions.map(({ emoji, profileId }) => ({
					emoji,
					mine: profileId === viewerId,
				}))
			: undefined,
		removed,
		state: item.state,
		title: removed ? undefined : item.title,
		type: item.type,
	};
}
