import { type Infer, v } from "convex/values";

/**
 * What Reflect showed as a session started, exactly as displayed: an opening
 * `question` is Xolace's words, an opening `line` the user's own from another
 * time (GLOSSARY.md). `ref` is what it came from (a library entry, a monthly
 * event, a quote, a session), as the app sent it: never trusted as an id.
 */
export const openingValidator = v.object({
	kind: v.union(v.literal("question"), v.literal("line")),
	ref: v.optional(v.string()),
	source: v.union(
		v.literal("default"),
		v.literal("late"),
		v.literal("monthly"),
		v.literal("library"),
		v.literal("picked"),
		v.literal("kept"),
		v.literal("quote_reply"),
		v.literal("past_moment")
	),
	text: v.string(),
});

export type Opening = Infer<typeof openingValidator>;

/** Admin sets no limit on a question, so this sits well past any real one: only a tampered one is cut. */
export const OPENING_MAX_CHARS = 1000;
const OPENING_REF_MAX_CHARS = 64;

/** The opening to store. A long or blank one never costs them the reflection. */
export function keptOpening(opening: Opening | undefined): Opening | undefined {
	const text = Array.from(opening?.text.trim() ?? "")
		.slice(0, OPENING_MAX_CHARS)
		.join("");
	if (!(opening && text)) {
		return;
	}
	const { kind, ref, source } = opening;
	const keepsRef = ref && ref.length <= OPENING_REF_MAX_CHARS;
	return { kind, source, text, ...(keepsRef ? { ref } : {}) };
}
