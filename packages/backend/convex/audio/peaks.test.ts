import { describe, expect, it } from "vitest";
import { PeakMeter } from "./peaks";

const RATE = 8000;

/** A mono signal, `seconds` long, with `level(t)` as its amplitude at time t. */
function tone(seconds: number, level: (t: number) => number, hz = 440) {
	const frames = Math.round(seconds * RATE);
	return Float32Array.from({ length: frames }, (_, i) => {
		const t = i / RATE;
		return level(t) * Math.sin(2 * Math.PI * hz * t);
	});
}

/** Feed channels to a meter in chunks of `chunk` frames. */
function measure(channels: Float32Array[], chunk = 1000) {
	const meter = new PeakMeter();
	const frames = channels[0]?.length ?? 0;
	for (let at = 0; at < frames; at += chunk) {
		const end = Math.min(frames, at + chunk);
		meter.push({
			channelData: channels.map((c) => c.subarray(at, end)),
			samplesDecoded: end - at,
		});
	}
	return meter.finish();
}

describe("PeakMeter", () => {
	it("comes out the same however the audio is chunked", () => {
		const signal = tone(17.3, (t) => 0.2 + 0.7 * Math.abs(Math.sin(t)));
		const whole = measure([signal], signal.length);
		expect(measure([signal], 1)).toEqual(whole);
		expect(measure([signal], 255)).toEqual(whole);
		expect(measure([signal], 4097)).toEqual(whole);
	});

	it("returns null when no audio came through", () => {
		const meter = new PeakMeter();
		meter.push({ channelData: [], samplesDecoded: 0 });
		expect(meter.finish()).toBeNull();
	});
});
