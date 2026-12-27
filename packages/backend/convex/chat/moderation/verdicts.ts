import type { Infer } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import type { Checked, CheckedKey } from "../core/checked";
import { checkValidator } from "./validators";

type Verdict = Doc<"moderation_verdicts">;

export type Check = Infer<typeof checkValidator>;

export const CHECKS = checkValidator.members.map(({ value }) => value);
const BATCH = 100;

export const recordVerdict = (
	ctx: MutationCtx,
	{ item, key }: Checked,
	verdict: Omit<
		Verdict,
		"_creationTime" | "_id" | "at" | "conversationId" | keyof CheckedKey
	>
): Promise<Id<"moderation_verdicts">> =>
	ctx.db.insert("moderation_verdicts", {
		...verdict,
		...key,
		at: Date.now(),
		conversationId: item.conversationId,
	});

/** These words' verdicts: one a check, one for a release without them, and any rechecks'. */
export const verdictsOf = (
	ctx: QueryCtx,
	{ editId, itemId }: CheckedKey
): Promise<Verdict[]> =>
	ctx.db
		.query("moderation_verdicts")
		.withIndex("by_item_and_edit", (q) =>
			q.eq("itemId", itemId).eq("editId", editId)
		)
		.collect();

/** Which of the three checks have yet to answer in full. */
export async function unansweredChecks(
	ctx: QueryCtx,
	key: CheckedKey
): Promise<Check[]> {
	const answered = new Set<Verdict["source"]>();
	for (const { failed, source } of await verdictsOf(ctx, key)) {
		if (!failed) {
			answered.add(source);
		}
	}
	return CHECKS.filter((check) => !answered.has(check));
}

/** Whether `landing`, which answered in full, is the last of the three checks to. */
export const everyCheckAnswered = async (
	ctx: MutationCtx,
	key: CheckedKey,
	landing: Check
): Promise<boolean> =>
	(await unansweredChecks(ctx, key)).every((check) => check === landing);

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
