// PROTOTYPE (proto/flux-volume): Flux's face-kit bodies as open-bot-avatar definitions.

import { getExample } from "./engine/examples.ts";
import type { AvatarDefinition } from "./engine/types.ts";
import { validateAvatar } from "./engine/validate.ts";
import { NEW_BODIES, NEW_FACE_BODIES } from "./new-bodies";

// The engine wants geometry inside 8..92; the face kit's paths run 2..97.
const FIT = 0.86;
const CENTER = 50;
const NUMBER = /-?\d+(\.\d+)?/g;

const scaled = (d: string) =>
	d.replace(NUMBER, (n) => ((Number(n) - CENTER) * FIT + CENTER).toFixed(2));
const fitY = (y: number) => (y - CENTER) * FIT + CENTER;

const FLAME =
	"M50 97 C25 97 9 82 9 61 C9 43 19 31 31 22 C39 16 47 10 51 2 C55 10 55 18 60 23 C64 20 70 16 77 12 C78 19 79 25 82 31 C88 40 91 50 91 61 C91 82 75 97 50 97 Z";
const DROP =
	"M50 6 C58 22 86 42 86 63 C86 84 70 97 50 97 C30 97 14 84 14 63 C14 42 42 22 50 6 Z";
const CLOUD =
	"M24 88 C10 88 5 74 12 66 C5 55 14 42 27 45 C29 31 45 25 55 34 C63 23 82 28 81 43 C94 45 97 60 88 67 C95 78 87 90 75 88 Z";

// Chalk's rounded square (bodies.ts draws it as an RRect), as curves so `fit` can scale it.
const CHALK =
	"M34 12 L66 12 C79.25 12 90 22.75 90 36 L90 68 C90 81.25 79.25 92 66 92 L34 92 C20.75 92 10 81.25 10 68 L10 36 C10 22.75 20.75 12 34 12 Z";

type Eyes = { x: number; y: number; spacing: number; scale: number };

function define(id: string, path: string, eyes: Eyes): AvatarDefinition {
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

/** Eyes-only: the engine's close-set pills. */
const body = (id: string, d: string, eyeY: number, spread: number) =>
	define(id, scaled(d), {
		scale: 1.1,
		spacing: spread * FIT,
		x: CENTER,
		y: fitY(eyeY),
	});

/** Full face: the eyes as far apart as the face kit draws them. */
const faced = (id: string, d: string, eyeY: number, spread: number) =>
	define(id, scaled(d), {
		scale: 1.1,
		spacing: 2 * spread * FIT,
		x: CENTER,
		y: fitY(eyeY),
	});

/** The same engine body with its eyes moved apart for the full face. */
function widened(id: string, spacing: number): AvatarDefinition {
	const def = getExample(id) as AvatarDefinition;
	return define(`${id}-face`, def.body.path, { ...def.eyes, spacing });
}

export const PROTO_BODIES = {
	chalk: body("chalk", CHALK, 50, 15),
	cloud: body("cloud", CLOUD, 61, 14),
	drop: body("drop", DROP, 64, 13),
	envelope: NEW_BODIES.envelope,
	flame: body("flame", FLAME, 62, 14),
	lantern: NEW_BODIES.lantern,
	mug: getExample("mug") as AvatarDefinition,
	owl: NEW_BODIES.owl,
	plane: NEW_BODIES.plane,
	snail: NEW_BODIES.snail,
	sprout: getExample("sprout") as AvatarDefinition,
	teacup: NEW_BODIES.teacup,
};

/** The lineup: the five companions a user picks from. */
export const LINEUP: readonly ProtoBody[] = [
	"flame",
	"sprout",
	"cloud",
	"teacup",
	"lantern",
];

/**
 * Every body, in the order the chips show them: the lineup; the owl and snail, kept for a
 * later unlock (an achievement or Plus) and not shown to users yet; then the ones set aside.
 */
export const BODY_ORDER: readonly ProtoBody[] = [
	...LINEUP,
	"owl",
	"snail",
	"plane",
	"envelope",
	"mug",
	"drop",
	"chalk",
];

export type ProtoBody = keyof typeof PROTO_BODIES;

const ENGINE_FACE_SPACING = 22;
const ENGINE_FACE_K = 0.72;
const NEW_FACE_K = 0.8;
const newFace = (id: keyof typeof NEW_FACE_BODIES) => ({
	def: NEW_FACE_BODIES[id],
	k: NEW_FACE_K,
});

/** The same bodies for the full face, and how big its features draw on each (kit units). */
export const FACE_BODIES: Record<
	ProtoBody,
	{ def: AvatarDefinition; k: number }
> = {
	chalk: { def: faced("chalk", CHALK, 50, 15), k: FIT },
	cloud: { def: faced("cloud", CLOUD, 61, 14), k: FIT },
	drop: { def: faced("drop", DROP, 64, 13), k: FIT },
	envelope: newFace("envelope"),
	flame: { def: faced("flame", FLAME, 62, 14), k: FIT },
	lantern: newFace("lantern"),
	mug: { def: widened("mug", ENGINE_FACE_SPACING), k: ENGINE_FACE_K },
	owl: newFace("owl"),
	plane: newFace("plane"),
	snail: newFace("snail"),
	sprout: { def: widened("sprout", ENGINE_FACE_SPACING), k: ENGINE_FACE_K },
	teacup: newFace("teacup"),
};
