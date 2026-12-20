"use node";

import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalAction } from "../_generated/server";
import { r2 } from "../ai/paths/audioTracks";
import { type AudioFormat, formatOf } from "./formats";
import { type DecodedChunk, PeakMeter } from "./peaks";
import { WavDecoder } from "./wav";

/**
 * Node, for the MP3 decoder: `mpg123-decoder` is mpg123 compiled to
 * WebAssembly, with no native binary to install.
 */

const URL_TTL_SEC = 10 * 60;

const RETRY_DELAY_MS = 10 * 60 * 1000;

const LENGTH_SLACK = 0.02;
const LENGTH_SLACK_SEC = 1.5;

interface Decoder {
	decode: (bytes: Uint8Array) => DecodedChunk;
	free: () => void;
}

async function openDecoder(format: AudioFormat): Promise<Decoder> {
	if (format === "wav") {
		const wav = new WavDecoder();
		return { decode: (bytes) => wav.decode(bytes), free: () => undefined };
	}
	const { MPEGDecoder } = await import("mpg123-decoder");
	const mp3 = new MPEGDecoder();
	await mp3.ready;
	return mp3;
}

interface Measured {
	peaks: number[];
	seconds: number | null;
}

export async function measureStream(
	format: AudioFormat,
	stream: ReadableStream<Uint8Array>
): Promise<Measured> {
	const decoder = await openDecoder(format);
	const meter = new PeakMeter();
	const reader = stream.getReader();
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			meter.push(decoder.decode(value));
		}
	} catch (error) {
		await reader.cancel().catch(() => undefined);
		throw error;
	} finally {
		decoder.free();
		reader.releaseLock();
	}
	const peaks = meter.finish();
	if (!peaks) {
		throw new Error("no audio decoded");
	}
	return { peaks, seconds: meter.seconds };
}

/**
 * Whether the audio that decoded is as long as the track says. mpg123 skips
 * damaged frames without an error, and a truncated object just ends early,
 * so either would otherwise spread 60 bars over the wrong stretch of audio.
 * `durationSec` is whole seconds from the browser or the ingest script.
 */
export function lengthMismatch(seconds: number | null, durationSec: number) {
	if (seconds === null) {
		return "the decoder never gave a sample rate";
	}
	const slack = Math.max(LENGTH_SLACK_SEC, durationSec * LENGTH_SLACK);
	if (Math.abs(seconds - durationSec) <= slack) {
		return null;
	}
	return `decoded ${seconds.toFixed(1)} s of a ${durationSec} s track (damaged or cut short)`;
}

const transient = (status: number) => status === 429 || status >= 500;

export const measure = internalAction({
	args: {
		retry: v.optional(v.boolean()),
		trackId: v.id("audio_tracks"),
	},
	handler: async (ctx, { retry = false, trackId }) => {
		const track = await ctx.runQuery(internal.audio.trackPeaks.toMeasure, {
			trackId,
		});
		if (!track) {
			return null;
		}
		const skip = (why: string) =>
			console.warn(
				`measurePeaks: ${track.slug} (${track.key}) has no peaks: ${why}`
			);
		const retryLater = async (why: string) => {
			if (retry) {
				skip(`${why}, again on retry`);
				return;
			}
			console.warn(
				`measurePeaks: ${track.slug} (${track.key}): ${why}; trying once more in ${RETRY_DELAY_MS / 60_000} minutes`
			);
			await ctx.scheduler.runAfter(
				RETRY_DELAY_MS,
				internal.audio.measurePeaks.measure,
				{ retry: true, trackId }
			);
		};
		const format = formatOf(track.key);
		if (!format) {
			skip("no decoder for its format; the player draws its line");
			return null;
		}
		let response: Response;
		try {
			response = await fetch(
				await r2.getUrl(track.key, { expiresIn: URL_TTL_SEC })
			);
		} catch (error) {
			await retryLater(
				`couldn't reach R2 (${error instanceof Error ? error.message : String(error)})`
			);
			return null;
		}
		if (!(response.ok && response.body)) {
			await response.body?.cancel();
			if (transient(response.status)) {
				await retryLater(`R2 answered ${response.status}`);
			} else {
				skip(`R2 answered ${response.status}`);
			}
			return null;
		}
		try {
			const { peaks, seconds } = await measureStream(format, response.body);
			const mismatch = lengthMismatch(seconds, track.durationSec);
			if (mismatch) {
				skip(mismatch);
				return null;
			}
			await ctx.runMutation(internal.audio.trackPeaks.save, {
				peaks,
				sha256: track.sha256,
				trackId,
			});
		} catch (error) {
			skip(error instanceof Error ? error.message : String(error));
		}
		return null;
	},
	returns: v.null(),
});
