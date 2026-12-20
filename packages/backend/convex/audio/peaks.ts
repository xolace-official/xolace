import { ConvexError } from "convex/values";

export const PEAK_BARS = 60;

const REFERENCE_RANK = 3;

export const SILENCE_RMS = 10 ** (-70 / 20);

const ROUND = 100;

const BLOCK_FRAMES = 32;

const PAGE_BLOCKS = 65_536;

export interface DecodedChunk {
	channelData: readonly Float32Array[];
	sampleRate?: number;
	samplesDecoded: number;
}

export class PeakMeter {
	readonly #pages: Float64Array[] = [];
	#blocks = 0;
	#energy = 0;
	#inBlock = 0;
	#frames = 0;
	#sampleRate = 0;

	get seconds(): number | null {
		return this.#sampleRate > 0 ? this.#frames / this.#sampleRate : null;
	}

	push({ channelData, sampleRate, samplesDecoded }: DecodedChunk) {
		if (sampleRate) {
			this.#sampleRate = sampleRate;
		}
		const channels = channelData.length;
		if (channels === 0) {
			return;
		}
		for (let i = 0; i < samplesDecoded; i++) {
			let square = 0;
			for (const channel of channelData) {
				const sample = channel[i] ?? 0;
				square += sample * sample;
			}
			this.#energy += square / channels;
			this.#inBlock += 1;
			if (this.#inBlock === BLOCK_FRAMES) {
				this.#closeBlock();
			}
		}
		this.#frames += samplesDecoded;
	}

	#closeBlock() {
		const at = this.#blocks % PAGE_BLOCKS;
		if (at === 0) {
			this.#pages.push(new Float64Array(PAGE_BLOCKS));
		}
		const page = this.#pages.at(-1);
		if (page) {
			page[at] = this.#energy;
		}
		this.#blocks += 1;
		this.#energy = 0;
		this.#inBlock = 0;
	}

	finish(): number[] | null {
		if (this.#frames === 0) {
			return null;
		}
		if (this.#inBlock > 0) {
			this.#closeBlock();
		}
		const pages = this.#pages;
		const block = (j: number) =>
			pages[Math.floor(j / PAGE_BLOCKS)]?.[j % PAGE_BLOCKS] ?? 0;
		return normalisePeaks(sliceRms(block, this.#blocks, this.#frames));
	}
}

function sliceRms(
	block: (j: number) => number,
	blocks: number,
	frames: number
): number[] {
	let j = 0;
	let before = 0;
	const energyBefore = (x: number) => {
		while (j < blocks - 1 && (j + 1) * BLOCK_FRAMES <= x) {
			before += block(j);
			j += 1;
		}
		const start = j * BLOCK_FRAMES;
		const length = Math.min(BLOCK_FRAMES, frames - start);
		return before + (block(j) * Math.min(x - start, length)) / length;
	};
	const width = frames / PEAK_BARS;
	let previous = 0;
	return Array.from({ length: PEAK_BARS }, (_, i) => {
		const upTo = energyBefore((i + 1) * width);
		const energy = upTo - previous;
		previous = upTo;
		return Math.sqrt(Math.max(0, energy) / width);
	});
}

export function normalisePeaks(rms: readonly number[]): number[] {
	const reference = [...rms].sort((a, b) => b - a)[REFERENCE_RANK - 1] ?? 0;
	if (!(reference >= SILENCE_RMS)) {
		return rms.map(() => 0);
	}
	return rms.map(
		(value) => Math.round(Math.min(1, value / reference) * ROUND) / ROUND
	);
}

export function assertPeaks(peaks: readonly number[]) {
	if (
		peaks.length !== PEAK_BARS ||
		!peaks.every((p) => Number.isFinite(p) && p >= 0 && p <= 1)
	) {
		throw new ConvexError(
			`peaks must be ${PEAK_BARS} numbers from 0 to 1 (got ${peaks.length})`
		);
	}
}
