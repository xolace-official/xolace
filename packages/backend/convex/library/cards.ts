import { v } from "convex/values";
import schema from "../schema";

const { kind: kindValidator } = schema.tables.library_entries.validator.fields;

export const listItemValidator = v.object({
	_id: v.id("library_entries"),
	coverThumbhash: v.optional(v.string()),
	coverThumbUrl: v.optional(v.string()),
	coverUrl: v.optional(v.string()),
	dek: v.string(),
	kind: kindValidator,
	newUntil: v.optional(v.number()),
	primarySubject: v.string(),
	readMin: v.number(),
	slug: v.string(),
	title: v.string(),
});

/**
 * A list item as the entry cards draw it: plus views and this reader's saved
 * state, and their read mark. `finished` and `position` are optional
 * only so the validator reads as additive; `cardSignals` always sets
 * `finished`, and `position` whenever the reader has one.
 *
 * Read them together: `position` is the last place written, so a finished
 * entry can still carry one (even 1), and it can be 0. Check `finished` first;
 * only an unfinished entry with `position > 0` is partway.
 */
export const cardItemValidator = v.object({
	...listItemValidator.fields,
	finished: v.optional(v.boolean()),
	listenMin: v.optional(v.number()),
	position: v.optional(v.number()),
	saved: v.boolean(),
	views: v.number(),
});
