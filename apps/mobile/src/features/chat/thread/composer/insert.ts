import { CHARACTER } from "../../emoji/character";

/** Puts `what` where the cursor is, in place of what is selected. `at` is just after it. */
export function insertAt(
	text: string,
	selection: { end: number; start: number },
	what: string
): { at: number; text: string } {
	"worklet";
	const start = Math.min(selection.start, text.length);
	const end = Math.max(start, Math.min(selection.end, text.length));
	return {
		at: start + what.length,
		text: text.slice(0, start) + what + text.slice(end),
	};
}

/**
 * How long the first `characters` of a text are to JavaScript, where an emoji counts for two or
 * more. SwiftUI's cursor counts it as one.
 */
export function unitsIn(text: string, characters: number): number {
	"worklet";
	return (text.match(new RegExp(CHARACTER, "gu")) ?? [])
		.slice(0, characters)
		.join("").length;
}
