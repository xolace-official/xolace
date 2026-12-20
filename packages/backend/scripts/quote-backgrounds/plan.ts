export const VIDEO = { fps: 30, height: 1280, width: 720 } as const;
export const VIDEO_TARGET_BYTES = 1_250_000;
const VIDEO_KBPS = { max: 2500, min: 900 } as const;
export const AUDIO = {
	bitrate: "96k",
	crossfade: 2,
	loudness: -24,
	targetSeconds: 30,
	truePeak: -2,
} as const;
export const STILL = {
	height: 1920,
	maxBytes: 450_000,
	minQuality: 75,
	quality: 90,
	smartSubsample: true,
	width: 1080,
} as const;

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export const seamSeconds = (duration: number) =>
	round3(Math.min(1, duration / 6));

export function videoKbps(seconds: number): number {
	const kbps = Math.round((VIDEO_TARGET_BYTES * 8) / seconds / 1000);
	return Math.min(VIDEO_KBPS.max, Math.max(VIDEO_KBPS.min, kbps));
}

export function videoFilter(duration: number): string {
	const f = seamSeconds(duration);
	const { fps, height, width } = VIDEO;
	return [
		`[0:v]fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,format=yuv420p,split=2[a][b]`,
		`[a]trim=start=${f}:end=${round3(duration)},setpts=PTS-STARTPTS[main]`,
		`[b]trim=start=0:end=${f},setpts=PTS-STARTPTS[head]`,
		`[main][head]xfade=transition=fade:duration=${f}:offset=${round3(duration - 2 * f)},format=yuv420p[v]`,
	].join(";");
}

export function videoArgs(opts: {
	duration: number;
	input: string;
	output: string;
	pass: 1 | 2;
	passlog: string;
}): string[] {
	const kbps = videoKbps(opts.duration - seamSeconds(opts.duration));
	return [
		"-y",
		"-i",
		opts.input,
		"-filter_complex",
		videoFilter(opts.duration),
		"-map",
		"[v]",
		"-an",
		"-c:v",
		"libx264",
		"-preset",
		"slow",
		"-profile:v",
		"high",
		"-b:v",
		`${kbps}k`,
		"-maxrate",
		`${Math.round(kbps * 1.5)}k`,
		"-bufsize",
		`${kbps * 2}k`,
		"-pass",
		String(opts.pass),
		"-passlogfile",
		opts.passlog,
		"-movflags",
		"+faststart",
		...(opts.pass === 1 ? ["-f", "mp4", "/dev/null"] : [opts.output]),
	];
}

export interface AudioPlan {
	crossfade: number;
	length: number;
	rotations: number[];
	seam: number;
}

const PHI = 0.618_034;

export function audioPlan(duration: number): AudioPlan {
	const seam = round3(Math.min(1.5, duration / 4));
	const base = duration - seam;
	const crossfade = round3(Math.min(AUDIO.crossfade, base / 3));
	const copies = Math.max(
		2,
		Math.ceil(AUDIO.targetSeconds / (base - crossfade))
	);
	const rotations = Array.from({ length: copies }, (_, k) =>
		round3(((k * PHI) % 1) * base)
	);
	return {
		crossfade,
		length: round3(copies * (base - crossfade)),
		rotations,
		seam,
	};
}

/** The sound's sample rate, and AAC's frame: a track a whole number of frames
 * long gets no end padding, which would put a click at the wrap. */
export const SAMPLE_RATE = 48_000;
export const AAC_FRAME = 1024;

export function seamAudioFilter(
	samples: number,
	seam: number,
	wholeFrames = false
): string {
	const seamSamples = Math.round(seam * SAMPLE_RATE);
	const out = samples - seamSamples;
	const kept = wholeFrames ? out - (out % AAC_FRAME) : out;
	return [
		"[0:a]asplit=2[a][b]",
		`[a]atrim=start_sample=${seamSamples}:end_sample=${seamSamples + kept},asetpts=PTS-STARTPTS[main]`,
		`[b]atrim=start_sample=0:end_sample=${seamSamples},asetpts=PTS-STARTPTS[head]`,
		`[main][head]acrossfade=ns=${seamSamples}:c1=qsin:c2=qsin`,
	].join(";");
}

export function gainDb(measured: {
	loudness: number;
	truePeak: number;
}): number {
	const gain = Math.min(
		AUDIO.loudness - measured.loudness,
		AUDIO.truePeak - measured.truePeak
	);
	return Math.round(gain * 10) / 10;
}

export function rotateFilter(length: number, at: number): string {
	if (at <= 0) {
		return "[0:a]anull";
	}
	return [
		"[0:a]asplit=2[a][b]",
		`[a]atrim=start=${at}:end=${round3(length)},asetpts=PTS-STARTPTS[tail]`,
		`[b]atrim=start=0:end=${at},asetpts=PTS-STARTPTS[lead]`,
		"[tail][lead]concat=n=2:v=0:a=1",
	].join(";");
}

export function chainFilter(count: number, crossfade: number): string {
	const steps: string[] = [];
	let last = "[0:a]";
	for (let i = 1; i < count; i++) {
		const out = i === count - 1 ? "" : `[x${i}]`;
		steps.push(
			`${last}[${i}:a]acrossfade=d=${crossfade}:c1=qsin:c2=qsin${out}`
		);
		last = `[x${i}]`;
	}
	return steps.join(";");
}

export function artFileName(
	files: readonly string[],
	key: string,
	exts: readonly string[]
): string | undefined {
	for (const ext of exts) {
		const hit = files.find(
			(file) => file.toLowerCase() === `${key}.${ext}`.toLowerCase()
		);
		if (hit) {
			return hit;
		}
	}
	return undefined;
}

const STILL_QUALITY_STEP = 3;

export const nextStillQuality = (quality: number) =>
	Math.max(STILL.minQuality, quality - STILL_QUALITY_STEP);
