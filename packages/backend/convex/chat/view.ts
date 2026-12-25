import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	itemPartValidator,
	itemStateValidator,
	itemTypeValidator,
	timelineEventKindValidator,
} from "./validators";

/** A timeline item as a member gets it: no profile ids, and never a staff member. */
export const itemViewValidator = v.object({
	/** The author's own key for retrying a send; only they get it back. */
	clientId: v.optional(v.string()),
	createdAt: v.number(),
	event: v.optional(v.object({ kind: timelineEventKindValidator })),
	/** What to show for an item or part this build doesn't know. */
	fallbackText: v.string(),
	itemId: v.id("chat_items"),
	/** The viewer wrote this message, or did what this event says. */
	mine: v.boolean(),
	parts: v.array(itemPartValidator),
	releasedAt: v.optional(v.number()),
	seq: v.number(),
	state: itemStateValidator,
	type: itemTypeValidator,
});

export function itemView(
	item: Doc<"chat_items">,
	viewerId: Id<"emotional_profiles">
): Infer<typeof itemViewValidator> {
	const by = item.authorProfileId ?? item.event?.actorProfileId;
	const mine = by === viewerId;
	return {
		clientId: mine ? item.clientId : undefined,
		createdAt: item.createdAt,
		event: item.event && { kind: item.event.kind },
		fallbackText: item.fallbackText,
		itemId: item._id,
		mine,
		parts: item.parts,
		releasedAt: item.releasedAt,
		seq: item.seq,
		state: item.state,
		type: item.type,
	};
}
