import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { checkValidator } from "./validators";

type Verdict = Doc<"moderation_verdicts">;

const CHECKS = checkValidator.members.map(({ value }) => value);
const BATCH = 100;

export const recordVerdict = (
	ctx: MutationCtx,
	item: Doc<"chat_items">,
	verdict: Omit<
		Verdict,
		"_creationTime" | "_id" | "at" | "conversationId" | "itemId"
	>
): Promise<Id<"moderation_verdicts">> =>
	ctx.db.insert("moderation_verdicts", {
		...verdict,
		at: Date.now(),
		conversationId: item.conversationId,
		itemId: item._id,
	});

/** A message's verdicts: four at most, one a check and one for a release without them. */
export const verdictsOf = (
	ctx: QueryCtx,
	itemId: Id<"chat_items">
): Promise<Verdict[]> =>
	ctx.db
		.query("moderation_verdicts")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.collect();

/** Whether `landing`, which answered in full, is the last of a message's three checks to. */
export async function everyCheckAnswered(
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	landing: (typeof CHECKS)[number]
): Promise<boolean> {
	const answered = new Set<Verdict["source"]>([landing]);
	for (const { failed, source } of await verdictsOf(ctx, itemId)) {
		if (!failed) {
			answered.add(source);
		}
	}
	return CHECKS.every((check) => answered.has(check));
}

/** Deletes a conversation's verdicts, a batch a call. False: call again for the rest. */
export async function purgeVerdicts(
	ctx: MutationCtx,
	conversationId: Id<"chat_conversations">
): Promise<boolean> {
	const rows = await ctx.db
		.query("moderation_verdicts")
		.withIndex("by_conversation", (q) => q.eq("conversationId", conversationId))
		.take(BATCH);
	for (const row of rows) {
		await ctx.db.delete("moderation_verdicts", row._id);
	}
	return rows.length < BATCH;
}
