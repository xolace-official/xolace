import { type Infer, v } from "convex/values";

/** What ElevenLabs says about a piece it made, kept for the library (ADR 0008). */
export const songMetadataValidator = v.object({
	description: v.optional(v.string()),
	genres: v.array(v.string()),
	isExplicit: v.optional(v.boolean()),
	languages: v.array(v.string()),
	title: v.optional(v.string()),
});

export type SongMetadata = Infer<typeof songMetadataValidator>;

/**
 * Why a piece failed (#998), for staff's failures by kind: ElevenLabs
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
 * Why a piece's words were turned away (#999), for staff's refusal counts:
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
 * ElevenLabs turned a held piece's words away (#999): names (with its
 * suggested words, when it sent some) or anything else (`harmful`, shown
 * as a content refusal, never a crisis).
 */
export const pieceRefusalValidator = v.object({
	kind: v.union(v.literal("names"), v.literal("harmful")),
	suggestion: v.optional(v.string()),
});

export type PieceRefusal = Infer<typeof pieceRefusalValidator>;

/**
 * One sung word and when it is sung, in ms, as ElevenLabs timed it (#1000):
 * the player's lyrics follow these. Only a piece with lyrics has them.
 */
export const wordTimestampValidator = v.object({
	endMs: v.number(),
	startMs: v.number(),
	word: v.string(),
});

export type WordTimestamp = Infer<typeof wordTimestampValidator>;
