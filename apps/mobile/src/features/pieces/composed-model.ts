import type { api } from "@xolace/backend/api";
import type { FunctionArgs } from "convex/server";
import type { Drafted } from "./draft-model";
import { lyricsToSend, type PlanSections, type Words } from "./words-model";

/** What generate's `composed` says (#1011): flags only, never words. */
export type Composed = NonNullable<
	FunctionArgs<typeof api.pieces.make.generate>["composed"]
>;

/**
 * Where the composer's words came from (#1011), so `piece_started` can say
 * what the maker changed without any words leaving the device: what Xolace
 * drafted or put back, per field, to compare against at generate, whether
 * the lyrics are a draft, and whether a failed or refused piece's words
 * were reused. In memory only: after a restart nothing reads as edited.
 */
export interface Provenance {
	description?: string;
	lyrics?: string;
	lyricsDrafted: boolean;
	/** The plan as JSON, compared whole. */
	sections?: string;
	wordsReused: boolean;
}

export const NO_PROVENANCE: Provenance = {
	lyricsDrafted: false,
	wordsReused: false,
};

const planKey = (sections: PlanSections | null) =>
	JSON.stringify(sections ?? null);

/** Xolace drafted one field: an edit is measured from the draft. */
export function afterDraft(
	p: Provenance,
	what: "description" | "lyrics",
	text: string
): Provenance {
	return what === "lyrics"
		? { ...p, lyrics: text.trim(), lyricsDrafted: true }
		: { ...p, description: text.trim() };
}

/** Draft for me filled its field, and the description with lyrics drafted from none. */
export function afterDrafted(
	p: Provenance,
	what: "description" | "lyrics",
	drafted: Drafted
): Provenance {
	const filled = afterDraft(p, what, drafted.text);
	return drafted.description === undefined
		? filled
		: afterDraft(filled, "description", drafted.description);
}

/** The Sections sheet drafted a plan (#1001). */
export const afterPlanDrafted = (
	p: Provenance,
	sections: PlanSections | null
): Provenance => ({ ...p, sections: planKey(sections) });

/**
 * Words put back whole: Make again (#1007), or a failed or refused piece's
 * ("Use these words", Use this, Edit mine, Kindling's `again`), which is
 * `reused`. Every field is measured from them, and none is a draft.
 */
export const afterPutBack = (words: Words, reused: boolean): Provenance => ({
	description: words.description.trim(),
	lyrics: lyricsToSend(words) ?? "",
	lyricsDrafted: false,
	sections: planKey(words.sections),
	wordsReused: reused,
});

/** What generate's `composed` sends, from where the words came and what they are now. */
export function composedOf(p: Provenance, words: Words): Composed {
	const lyrics = lyricsToSend(words) ?? "";
	return {
		editedDescription:
			p.description !== undefined && words.description.trim() !== p.description,
		editedLyrics: p.lyrics !== undefined && lyrics !== p.lyrics,
		editedSections:
			p.sections !== undefined && planKey(words.sections) !== p.sections,
		lyricsDrafted: p.lyricsDrafted,
		wordsReused: p.wordsReused,
	};
}
