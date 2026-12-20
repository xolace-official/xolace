import { type Infer, v } from "convex/values";

/**
 * Not M4A: no decoder for it runs in Convex without a native ffmpeg.
 */
export const audioFormatValidator = v.union(v.literal("mp3"), v.literal("wav"));

export type AudioFormat = Infer<typeof audioFormatValidator>;

const AUDIO_FORMATS = ["mp3", "wav"] as const satisfies readonly AudioFormat[];

export function formatOf(name: string): AudioFormat | null {
	const ext = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
	return AUDIO_FORMATS.find((format) => format === ext) ?? null;
}
