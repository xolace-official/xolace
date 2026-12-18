import { describe, expect, it } from "vitest";
import { TONE_MP3_BASE64 } from "./fixtures.helpers";
import { lengthMismatch, measureStream } from "./measurePeaks";

const DAMAGED_TRACK_MESSAGE =
	/^decoded 1\.0 s of a 3 s track \(damaged or cut short\)$/;

/** `bytes` as a stream of `size`-byte chunks, as a fetch body arrives. */
function streamOf(bytes: Uint8Array, size: number) {
	let at = 0;
	return new ReadableStream<Uint8Array>({
		pull(controller) {
			if (at >= bytes.length) {
				controller.close();
				return;
			}
			controller.enqueue(bytes.slice(at, at + size));
			at += size;
		},
	});
}

const TONE_MP3 = Uint8Array.from(atob(TONE_MP3_BASE64), (c) => c.charCodeAt(0));
const TONE_SEC = 3;

/** A copy of `bytes` with `[from, to)` overwritten by noise, as a bad disk or transfer leaves it. */
function damaged(bytes: Uint8Array, from: number, to: number) {
	const out = bytes.slice();
	let x = 7;
	for (let i = from; i < to; i++) {
		x = (x * 16_807) % 2_147_483_647;
		out[i] = x % 256;
	}
	return out;
}

describe("measureStream", () => {
	// The fixture: full-level tone for 1 s, silence for 1 s, a quarter-level
	// tone for 1 s. The encoder's priming delay shifts it a few ms, so the
	// bars at each change are left out.
	it("decodes an MP3 through the WebAssembly decoder, in any chunking", async () => {
		for (const size of [97, 4096, TONE_MP3.length]) {
			const { peaks, seconds } = await measureStream(
				"mp3",
				streamOf(TONE_MP3, size)
			);
			expect(seconds).toBeCloseTo(TONE_SEC, 2);
			expect(lengthMismatch(seconds, TONE_SEC)).toBeNull();
			expect(peaks).toHaveLength(60);
			expect(peaks.slice(1, 19)).toEqual(new Array(18).fill(1));
			for (const p of peaks.slice(22, 39)) {
				expect(p).toBeLessThan(0.02);
			}
			for (const p of peaks.slice(42, 59)) {
				expect(p).toBeCloseTo(0.25, 1);
			}
		}
	});

	// mpg123 skips frames it can't decode and reports no error, so a damaged
	// or cut-short file still yields 60 bars, spread over the wrong audio.
	// Only its length gives it away.
	it("decodes a damaged MP3 short, without an error, and the length check catches it", async () => {
		const slightly = await measureStream(
			"mp3",
			streamOf(damaged(TONE_MP3, 3000, 3400), 4096)
		);
		expect(slightly.seconds).toBeLessThan(TONE_SEC - 0.05);
		const badly = await measureStream(
			"mp3",
			streamOf(damaged(TONE_MP3, 1500, 7500), 4096)
		);
		expect(badly.peaks).toHaveLength(60);
		expect(lengthMismatch(badly.seconds, TONE_SEC)).toMatch(
			DAMAGED_TRACK_MESSAGE
		);
	});
});
