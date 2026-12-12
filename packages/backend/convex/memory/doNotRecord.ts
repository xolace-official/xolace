import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * How many do-not-record entries the extraction prompt shows the model,
 * newest first: a hint only. The code check (`admitItems`) reads every entry
 * and refuses whatever the model proposes against any of them, so the prompt
 * and its cost stay bounded however long the list grows.
 */
export const DO_NOT_RECORD_HINT = 50;

/** An entry's words to match: its text, and a forgotten item's sentence. */
export const wordsToBlock = (entry: Doc<"memory_do_not_record">): string[] =>
	entry.itemText ? [entry.text, entry.itemText] : [entry.text];

/**
 * Every entry on a user's do-not-record list (#1080, #1081), for the readers
 * that block by it: extraction, corrections and every episode rebuild. It is
 * read whole on purpose. A capped slice leaves some entries unchecked, and
 * Xolace could learn again what they asked it to forget. The list grows only
 * when they forget something, and each entry is a few words, so a whole read
 * stays far inside a function's read limits.
 */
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
