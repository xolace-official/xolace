// Flux's bodies: what each one is drawn from, where its eyes sit, and its colour. A user picks
// one of the lineup in Talk; owl and snail are kept for a later unlock and nothing shows them.
import type { PaletteName } from "../face-palette";
import type { AvatarDefinition, AvatarEyes } from "./engine/types.ts";
import { validateAvatar } from "./engine/validate.ts";
import { fitAt } from "./outline-shapes";
import {
	CLOUD,
	FIT,
	FLAME,
	LANTERN,
	OWL,
	SNAIL,
	SPROUT,
	TEACUP,
} from "./outlines";

export type BodyName =
	| "flame"
	| "sprout"
	| "cloud"
	| "teacup"
	| "lantern"
	| "owl"
	| "snail";

/** The five a user picks from, in the carousel's order. */
export const LINEUP = [
	"flame",
	"sprout",
	"cloud",
	"teacup",
	"lantern",
] as const satisfies readonly BodyName[];

/** Kept in the code, unreachable by users (a later unlock or Plus). */
export const HIDDEN_BODIES = [
	"owl",
	"snail",
] as const satisfies readonly BodyName[];

type FixedPalette = Exclude<PaletteName, "theme" | "muted">;

interface Spec {
	/** A beak on the face plane (the owl's). */
	beak?: true;
	/** Eyes-only: the engine's close-set pills. */
	eyes: AvatarEyes;
	/** Kit units to face units for the full face's features. */
	faceScale: number;
	/** The full face wants its eyes further apart. */
	faceSpacing: number;
	palette: FixedPalette;
	path: string;
}

/** The face kit's eye row on a body it shares with the flat kit, moved as the outline was. */
const kitEyes = (y: number, spread: number): AvatarEyes => ({
	scale: 1.1,
	spacing: spread * FIT,
	x: 50,
	y: fitAt(y, FIT),
});

const NEW_FACE_SCALE = 0.8;
const NEW_FACE_SPACING = 24;

const SPECS: Record<BodyName, Spec> = {
	cloud: {
		eyes: kitEyes(61, 14),
		faceScale: FIT,
		faceSpacing: 2 * 14 * FIT,
		palette: "dusk",
		path: CLOUD,
	},
	flame: {
		eyes: kitEyes(62, 14),
		faceScale: FIT,
		faceSpacing: 2 * 14 * FIT,
		palette: "brand",
		path: FLAME,
	},
	lantern: {
		eyes: { scale: 1.1, spacing: 15, x: 50, y: 55 },
		faceScale: NEW_FACE_SCALE,
		faceSpacing: 20,
		palette: "ember",
		path: LANTERN,
	},
	owl: {
		beak: true,
		eyes: { scale: 1.25, spacing: 18, x: 50, y: 52 },
		faceScale: NEW_FACE_SCALE,
		faceSpacing: NEW_FACE_SPACING,
		palette: "dusk",
		path: OWL,
	},
	snail: {
		eyes: { scale: 1.15, spacing: 17, x: 60, y: 45 },
		faceScale: NEW_FACE_SCALE,
		faceSpacing: NEW_FACE_SPACING,
		palette: "moss",
		path: SNAIL,
	},
	sprout: {
		eyes: { scale: 1.05, spacing: 16, x: 50, y: 71 },
		faceScale: 0.72,
		faceSpacing: 22,
		palette: "moss",
		path: SPROUT,
	},
	teacup: {
		eyes: { scale: 1.1, spacing: 16, x: 47, y: 55 },
		faceScale: NEW_FACE_SCALE,
		faceSpacing: NEW_FACE_SPACING,
		palette: "sea",
		path: TEACUP,
	},
};

export type FaceMode = "eyes" | "full";

function define(id: string, path: string, eyes: AvatarEyes): AvatarDefinition {
	const result = validateAvatar({
		body: { path },
		eyes,
		id,
		name: id,
		version: 1,
	});
	if (!result.ok) {
		throw new Error(`${id}: ${result.errors.join("; ")}`);
	}
	return result.value;
}

const defined = new Map<string, AvatarDefinition>();

/** The engine definition of a body for a face mode, validated once. */
export function definitionOf(body: BodyName, face: FaceMode): AvatarDefinition {
	const key = `${body}-${face}`;
	let def = defined.get(key);
	if (!def) {
		const spec = SPECS[body];
		const eyes =
			face === "full" ? { ...spec.eyes, spacing: spec.faceSpacing } : spec.eyes;
		def = define(key, spec.path, eyes);
		defined.set(key, def);
	}
	return def;
}

export const paletteOf = (body: BodyName): FixedPalette => SPECS[body].palette;
export const faceScaleOf = (body: BodyName) => SPECS[body].faceScale;
export const hasBeak = (body: BodyName) => SPECS[body].beak === true;

export const BODY_NAMES = Object.keys(SPECS) as BodyName[];
