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
