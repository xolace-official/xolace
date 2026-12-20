import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

export const DO_NOT_RECORD_HINT = 50;

export const wordsToBlock = (entry: Doc<"memory_do_not_record">): string[] =>
	entry.itemText ? [entry.text, entry.itemText] : [entry.text];

export async function doNotRecordOf(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<Doc<"memory_do_not_record">[]> {
	const entries: Doc<"memory_do_not_record">[] = [];
	for await (const entry of ctx.db
		.query("memory_do_not_record")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)) {
		entries.push(entry);
	}
	return entries;
}
