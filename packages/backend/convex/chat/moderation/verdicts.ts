import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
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

/** Whether `landing` is the last of a message's three checks to report. */
export async function everyCheckIn(
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	landing: (typeof CHECKS)[number]
): Promise<boolean> {
	const landed = new Set<Verdict["source"]>([landing]);
	// Four rows at most: one a check, and one for the release without them.
	for await (const { source } of ctx.db
		.query("moderation_verdicts")
		.withIndex("by_item", (q) => q.eq("itemId", itemId))) {
		landed.add(source);
	}
	return CHECKS.every((check) => landed.has(check));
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
