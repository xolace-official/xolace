// One stack of a volume's cross-sections (the z-planes facing the viewer or the x-planes facing
// sideways) as flat arrays a frame worklet can walk, plus which slices a given size keeps.
// The rules are the engine's (render.ts: drawnSlices, sliceDetail), applied here once.
import type { VolumeSlice } from "./engine/volume.ts";

export interface StackSlices {
	/** Per slice, in part order: its plane's offset, its inset (z only), its path and part. */
	at: number[];
	/** 1 for a slice every size keeps: the core and each part's first and last. */
	essential: number[];
	falling: number[];
	inset: number[];
	part: number[];
	path: number[];
	/** Slice indices by `at`, rising and falling (each stable), for painting back to front. */
	rising: number[];
}

/** Flatten a stack's slices, part by part; `add` stores a slice's path and returns its index. */
export function stackSlices(
	parts: VolumeSlice[][],
	add: (s: VolumeSlice) => number
): StackSlices {
	const out: StackSlices = {
		at: [],
		essential: [],
		falling: [],
		inset: [],
		part: [],
		path: [],
		rising: [],
	};
	parts.forEach((slices, part) => {
		slices.forEach((s, j) => {
			const core = s.axis === "z" && s.at === 0 && s.inset === 0;
			out.at.push(s.at);
			out.inset.push(s.inset);
			out.part.push(part);
			out.path.push(add(s));
			out.essential.push(core || j === 0 || j === slices.length - 1 ? 1 : 0);
		});
	});
	const index = out.at.map((_, i) => i);
	out.rising = [...index].sort((a, b) => out.at[a] - out.at[b]);
	out.falling = [...index].sort((a, b) => out.at[b] - out.at[a]);
	return out;
}

/** Closest on-screen spacing, points, between the cross-sections an avatar keeps. Small Flux
 * keep fewer: the steps between slices don't show there, and each slice costs the same to draw. */
const SLICE_GAP_PT = 0.75;
const SMALL_GAP_PT = 1.5;
const TINY_GAP_PT = 2;
const SMALL_PT = 150;
const TINY_PT = 80;
const BOX = 100;

/** The slice spacing, points, an avatar `size` points wide keeps. */
export function sliceGapPt(size: number): number {
	if (size < TINY_PT) {
		return TINY_GAP_PT;
	}
	return size < SMALL_PT ? SMALL_GAP_PT : SLICE_GAP_PT;
}

/**
 * Which slices an avatar `size` points wide keeps (1) or drops (0): within each part, a slice
 * closer than sliceGapPt(size) to the last one kept goes, unless every size keeps it.
 */
export function keptAt(stack: StackSlices, size: number): number[] {
	const gap = size > 0 ? (sliceGapPt(size) * BOX) / size : 0;
	const kept: number[] = [];
	let part = -1;
	let last = Number.NEGATIVE_INFINITY;
	for (let i = 0; i < stack.at.length; i++) {
		if (stack.part[i] !== part) {
			part = stack.part[i];
			last = Number.NEGATIVE_INFINITY;
		}
		const keep = stack.essential[i] === 1 || stack.at[i] - last >= gap;
		if (keep) {
			last = stack.at[i];
		}
		kept.push(keep ? 1 : 0);
	}
	return kept;
}
