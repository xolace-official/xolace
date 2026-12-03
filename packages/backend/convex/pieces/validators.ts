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
