// What a volume body is drawn with, as plain data the frame worklet turns into Skia paints on
// the UI thread (ui-skia.ts): the body's gradient or fill, the eyes' ink and glint, and the
// full face's inks. `key` names the paints in the UI thread's cache.
import type { EyeStyle } from "../face-geo";
import { PALETTES, type PaletteName } from "../face-palette";

export interface LookColors {
	/** Token colours, as strings. */
	accent: string;
	blush: string;
	brow: string;
	glint: string;
	highlight: string;
	ink: string;
	muted: string;
	palette: PaletteName;
	sclera: string;
}

export interface LookSpec {
	beak: boolean;
	blush: string;
	brow: string;
	eyes: EyeStyle;
	full: boolean;
	glint: string;
	highlight: string;
	ink: string;
	key: string;
	mouth: string;
	positions: number[] | null;
	sclera: string;
	solid: string;
	/** A gradient top-left to bottom-right, or null for `solid`. */
	stops: string[] | null;
}

export function lookSpec(
	c: LookColors,
	face: { full: boolean; eyes: EyeStyle; beak: boolean }
): LookSpec {
	const set =
		c.palette === "theme" || c.palette === "muted" ? null : PALETTES[c.palette];
	const spec: Omit<LookSpec, "key"> = {
		beak: face.beak,
		blush: c.blush,
		brow: c.brow,
		eyes: face.eyes,
		full: face.full,
		glint: c.glint,
		highlight: c.highlight,
		ink: c.ink,
		mouth: set ? set.mouth : c.ink,
		positions: set ? set.positions : null,
		sclera: c.sclera,
		solid: c.palette === "muted" ? c.muted : c.accent,
		stops: set ? set.stops : null,
	};
	return { ...spec, key: JSON.stringify(spec) };
}
