const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

export const nativeVolume = (volume: number, gain = 1) =>
	clamp01(volume) * clamp01(gain);

export const nativeLoop = (loop: boolean, stopAtEnd = false) =>
	loop && !stopAtEnd;
