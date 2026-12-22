import { type Infer, v } from "convex/values";

/** What ElevenLabs says about a piece it made, kept for the library. */
export const songMetadataValidator = v.object({
	description: v.optional(v.string()),
	genres: v.array(v.string()),
	isExplicit: v.optional(v.boolean()),
	languages: v.array(v.string()),
	title: v.optional(v.string()),
});

export type SongMetadata = Infer<typeof songMetadataValidator>;

/**
 * Why a piece failed, for staff's failures by kind: ElevenLabs
 * answered with an error, ElevenLabs ran past its deadline, the audio never
 * reached storage, or the sweep found it stuck.
 */
export const pieceFailureValidator = v.union(
	v.literal("provider"),
	v.literal("timeout"),
	v.literal("storage"),
	v.literal("swept")
);

export type PieceFailure = Infer<typeof pieceFailureValidator>;

/**
 * Why a piece's words were turned away, for staff's refusal counts:
 * a crisis, Xolace's content check, ElevenLabs refusing names of artists,
 * songs or labels or lines from existing songs, ElevenLabs refusing for
 * anything else, or the check unable to run. Never the words themselves.
 */
export const pieceRefusalKindValidator = v.union(
	v.literal("crisis"),
	v.literal("content"),
	v.literal("names"),
	v.literal("harmful"),
	v.literal("unavailable")
);

export type PieceRefusalKind = Infer<typeof pieceRefusalKindValidator>;

/**
 * ElevenLabs turned a held piece's words away: names (with its
 * suggested words, when it sent some) or harmful content (`harmful`, shown
 * as a content refusal, never a crisis).
 */
export const pieceRefusalValidator = v.object({
	kind: v.union(v.literal("names"), v.literal("harmful")),
	suggestion: v.optional(v.string()),
});

export type PieceRefusal = Infer<typeof pieceRefusalValidator>;

/**
 * One sung word and when it is sung, in ms, as ElevenLabs timed it:
 * the player's lyrics follow these. Only a piece with lyrics has them.
 */
export const wordTimestampValidator = v.object({
	endMs: v.number(),
	startMs: v.number(),
	word: v.string(),
});

export type WordTimestamp = Infer<typeof wordTimestampValidator>;

/**
 * One part of a maker's section plan: its name, how long it is
 * next to the others (1–4), its styles, and the lines sung in it (none for
 * a part without words).
 */
export const pieceSectionValidator = v.object({
	lines: v.optional(v.string()),
	name: v.string(),
	styles: v.array(v.string()),
	weight: v.number(),
});

/**
 * A maker's section plan: styles for the whole piece, then its
 * parts in order. Xolace drafts it; the maker shapes it. `pieces/prompt.ts`
 * turns it into the composition plan ElevenLabs is sent.
 */
export const pieceSectionsValidator = v.object({
	sections: v.array(pieceSectionValidator),
	styles: v.array(v.string()),
});

export type PieceSections = Infer<typeof pieceSectionsValidator>;

/**
 * How the maker got to the words they sent, for analytics only:
 * flags, never words. Each is the app's to know: whether they reused a
 * failed or refused piece's words ("Use these words"), whether the lyrics
 * are a draft Xolace wrote, and whether they changed the description, the
 * lyrics or the section plan from what Xolace drafted or put back.
 */
export const pieceComposedValidator = v.object({
	editedDescription: v.optional(v.boolean()),
	editedLyrics: v.optional(v.boolean()),
	editedSections: v.optional(v.boolean()),
	lyricsDrafted: v.optional(v.boolean()),
	wordsReused: v.optional(v.boolean()),
});

export type PieceComposed = Infer<typeof pieceComposedValidator>;

/**
 * Where a piece was started: the Make tab, a Kindling twig's offer, or "Make a
 * piece for this kit" in the kit maker (#1239).
 */
export const pieceOriginValidator = v.union(
	v.literal("make"),
	v.literal("kindling"),
	v.literal("kit")
);
