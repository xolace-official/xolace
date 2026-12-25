import type { Infer } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { checkValidator } from "./validators";

type Verdict = Doc<"moderation_verdicts">;

export type Check = Infer<typeof checkValidator>;

export const CHECKS = checkValidator.members.map(({ value }) => value);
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

/** A message's verdicts: one a check, one for a release without them, and any rechecks'. */
export const verdictsOf = (
	ctx: QueryCtx,
	itemId: Id<"chat_items">
): Promise<Verdict[]> =>
	ctx.db
		.query("moderation_verdicts")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))
		.collect();

/** Which of a message's three checks have yet to answer in full. */
export async function unansweredChecks(
	ctx: QueryCtx,
	itemId: Id<"chat_items">
): Promise<Check[]> {
	const answered = new Set<Verdict["source"]>();
	for (const { failed, source } of await verdictsOf(ctx, itemId)) {
		if (!failed) {
			answered.add(source);
		}
	}
	return CHECKS.filter((check) => !answered.has(check));
}

/** Whether `landing`, which answered in full, is the last of a message's three checks to. */
export const everyCheckAnswered = async (
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	landing: Check
): Promise<boolean> =>
	(await unansweredChecks(ctx, itemId)).every((check) => check === landing);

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
