import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import { trackPeaksValidator } from "../lib/validators";
import { assertPeaks } from "./peaks";

export const drawsWaveform = (track: Pick<Doc<"audio_tracks">, "family">) =>
	track.family === "support";

export async function measurePeaksLater(
	ctx: MutationCtx,
	track: Pick<Doc<"audio_tracks">, "_id" | "family">,
	delayMs = 0
) {
	if (drawsWaveform(track)) {
		await ctx.scheduler.runAfter(delayMs, internal.audio.measurePeaks.measure, {
			trackId: track._id,
		});
	}
}

export const toMeasure = internalQuery({
	args: { trackId: v.id("audio_tracks") },
	handler: async (ctx, { trackId }) => {
		const track = await ctx.db.get("audio_tracks", trackId);
		if (!track || track.peaks !== undefined || !drawsWaveform(track)) {
			return null;
		}
		return {
			durationSec: track.durationSec,
			key: track.key,
			sha256: track.sha256,
			slug: track.slug,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			durationSec: v.number(),
			key: v.string(),
			sha256: v.string(),
			slug: v.string(),
		})
	),
});

export const save = internalMutation({
	args: {
		peaks: trackPeaksValidator,
		sha256: v.string(),
		trackId: v.id("audio_tracks"),
	},
	handler: async (ctx, { peaks, sha256, trackId }) => {
		assertPeaks(peaks);
		const track = await ctx.db.get("audio_tracks", trackId);
		if (track?.sha256 !== sha256) {
			return false;
		}
		await ctx.db.patch("audio_tracks", trackId, { peaks });
		return true;
	},
	returns: v.boolean(),
});
