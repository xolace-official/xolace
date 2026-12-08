// PROTOTYPE (proto/flux-volume): five candidate bodies for the lineup, drawn for the engine:
// a 0..100 box, geometry inside 8..92, outlines clockwise, holes counter-clockwise. Each
// clockwise subpath turns as its own part; a mirror-symmetric one turns round.
import type { AvatarDefinition } from "./engine/types.ts";
import { validateAvatar } from "./engine/validate.ts";

const KAPPA = 0.5523;
const n = (v: number) => Number(v.toFixed(2));

/** A rounded rectangle, clockwise. */
function rrect(x: number, y: number, w: number, h: number, r: number) {
	const k = r * KAPPA;
	const [x2, y2] = [x + w, y + h];
	return [
		`M${n(x + r)} ${n(y)}L${n(x2 - r)} ${n(y)}`,
		`C${n(x2 - r + k)} ${n(y)} ${n(x2)} ${n(y + r - k)} ${n(x2)} ${n(y + r)}`,
		`L${n(x2)} ${n(y2 - r)}`,
		`C${n(x2)} ${n(y2 - r + k)} ${n(x2 - r + k)} ${n(y2)} ${n(x2 - r)} ${n(y2)}`,
		`L${n(x + r)} ${n(y2)}`,
		`C${n(x + r - k)} ${n(y2)} ${n(x)} ${n(y2 - r + k)} ${n(x)} ${n(y2 - r)}`,
		`L${n(x)} ${n(y + r)}`,
		`C${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)}Z`,
	].join("");
}

/** A circle: clockwise as an outline, counter-clockwise as a hole. */
function circle(cx: number, cy: number, r: number, hole = false) {
	const s = hole ? 0 : 1;
	return `M${n(cx - r)} ${n(cy)}A${r} ${r} 0 1 ${s} ${n(cx + r)} ${n(cy)}A${r} ${r} 0 1 ${s} ${n(cx - r)} ${n(cy)}Z`;
}

/** A stalk from (x1, y1) to (x2, y2), `w` wide, as a clockwise quad. */
function stalk(x1: number, y1: number, x2: number, y2: number, w: number) {
	const len = Math.hypot(x2 - x1, y2 - y1);
	const [nx, ny] = [((y2 - y1) / len) * (w / 2), (-(x2 - x1) / len) * (w / 2)];
	const pts = [
		[x1 + nx, y1 + ny],
		[x2 + nx, y2 + ny],
		[x2 - nx, y2 - ny],
		[x1 - nx, y1 - ny],
	];
	// Shoelace on screen (y down): positive is clockwise.
	let area = 0;
	for (let i = 0; i < pts.length; i++) {
		const [a, b] = [pts[i], pts[(i + 1) % pts.length]];
		area += a[0] * b[1] - b[0] * a[1];
	}
	const ordered = area > 0 ? pts : [...pts].reverse();
	return `M${ordered.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}Z`;
}

/** A light you carry: a loop, a chimney, a wide roof whose eaves overhang the glass (the
 * face), a flared base. Symmetric parts turn round, so the roof and base come out as cones.
 * No posts: drawn in the body's one colour they only widen the glass. */
const LANTERN = [
	circle(50, 14, 5.5),
	circle(50, 14, 2.5, true),
	rrect(44, 18, 12, 6, 2),
	"M44 22L56 22C58 22 60 23 62 24L80 32C84 34 83 37 79 37L21 37C17 37 16 34 20 32L38 24C40 23 42 22 44 22Z",
	rrect(30, 35, 40, 39, 8),
	"M31 72L69 72C72 72 73 74 74 76L76 82C77 85 75 86 72 86L28 86C25 86 23 85 24 82L26 76C27 74 28 72 31 72Z",
].join("");

/** A cup of tea: the bowl (the face) under a rim, a dish of a saucer, a loop handle and a
 * curl of steam. */
const TEACUP = [
	"M44 33C38 29 38 23 43 19C48 16 48 12 45 8C53 10 56 17 50 22C46 25 47 29 50 32Z",
	rrect(15, 34, 64, 7, 3.5),
	"M20 38L74 38C77 38 78 40 78 43C77 64 67 77 47 77C27 77 17 64 16 43C16 40 17 38 20 38Z",
	circle(80, 53, 9),
	circle(82, 53, 4.5, true),
	"M14 75L80 75C83 75 84 77 82 79C79 83 74 86 68 86L26 86C20 86 15 83 12 79C10 77 11 75 14 75Z",
].join("");

/** At your own pace: a round shell (the face) on a foot, a head and two feelers. */
const SNAIL = [
	stalk(16, 47, 14, 29, 6),
	circle(14, 26, 5),
	stalk(25, 47, 27, 27, 6),
	circle(27, 24, 5),
	"M20 42C26 42 30 46 30 53L30 72L84 72C89 72 92 76 92 79C92 83 89 86 84 86L20 86C14 86 10 82 10 76L10 53C10 46 14 42 20 42Z",
	circle(60, 46, 29),
].join("");

/** A letter on its way: the envelope (the face) with the letter rising out of it. Flat, so
 * one outline: it turns as a card. */
const ENVELOPE =
	"M18 40L27 40L27 24C27 19 29 16 34 16L66 16C71 16 73 19 73 24L73 40L82 40C87 40 90 43 90 48L90 74C90 79 87 82 82 82L18 82C13 82 10 79 10 74L10 48C10 43 13 40 18 40Z";

/** The night companion: a round egg of a body (it turns as a solid), tufts flaring outward,
 * wings standing off its sides and three-toed feet. Each piece is its own part, so a cat's
 * single head-and-ears outline never forms. */
const OWL = [
	"M31 34C29 29 26 24 23 21C22 20 23 19 24.5 19.5C27 20.5 29 22 31 23.5C30.5 21 30 19 30 17C30 15.5 31.5 15 32.5 16C36 19.5 40 23 43 26Z",
	"M57 26C60 23 64 19.5 67.5 16C68.5 15 70 15.5 70 17C70 19 69.5 21 69 23.5C71 22 73 20.5 75.5 19.5C77 19 78 20 77 21C74 24 71 29 69 34Z",
	"M50 21C63 21 74 32 77 46C80 60 78 75 67 82C62 85 56 86 50 86C44 86 38 85 33 82C22 75 20 60 23 46C26 32 37 21 50 21Z",
	"M28 72C26 76 24 80 22 83C17 80 14 73 14 65C14 56 19 49 27 45Z",
	"M73 45C81 49 86 56 86 65C86 73 83 80 78 83C76 80 74 76 72 72Z",
	"M35 83C35 81 47 81 47 83C47 85 46 89 44.5 89C43.5 89 43 88 43 87C43 89 42 90 41 90C40 90 39 89 39 87C39 88 38.5 89 37.5 89C36 89 35 86 35 83Z",
	"M53 83C53 81 65 81 65 83C65 85 64 89 62.5 89C61.5 89 61 88 61 87C61 89 60 90 59 90C58 90 57 89 57 87C57 88 56.5 89 55.5 89C54 89 53 86 53 83Z",
].join("");

/** Letters fly to a stranger: a chunky paper plane, its wing (the face) over the folded keel. */
const PLANE = [
	"M18 26L86 48C91 50 91 54 86 56L19 78C14 80 10 76 13 71L24 52L12 33C10 28 14 24 18 26Z",
	"M32 60L78 56C82 56 83 59 80 61L47 84C43 87 38 85 37 81L31 65C30 62 30 60 32 60Z",
].join("");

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

const SHAPES = {
	envelope: { eyes: { scale: 1.1, spacing: 17, x: 50, y: 60 }, path: ENVELOPE },
	lantern: { eyes: { scale: 1.1, spacing: 15, x: 50, y: 55 }, path: LANTERN },
	owl: { eyes: { scale: 1.25, spacing: 18, x: 50, y: 52 }, path: OWL },
	plane: { eyes: { scale: 1, spacing: 15, x: 46, y: 52 }, path: PLANE },
	snail: { eyes: { scale: 1.15, spacing: 17, x: 60, y: 45 }, path: SNAIL },
	teacup: { eyes: { scale: 1.1, spacing: 16, x: 47, y: 55 }, path: TEACUP },
} as const;

export type NewBody = keyof typeof SHAPES;

/** Eyes-only. */
export const NEW_BODIES = Object.fromEntries(
	Object.entries(SHAPES).map(([id, s]) => [id, define(id, s.path, s.eyes)])
) as Record<NewBody, AvatarDefinition>;

const FACE_SPACING = 24;
/** Bodies too narrow for the full face's usual spacing. */
const NARROW_FACE: Partial<Record<NewBody, number>> = { lantern: 20 };

/** The full face wants the eyes further apart. */
export const NEW_FACE_BODIES = Object.fromEntries(
	Object.entries(SHAPES).map(([id, s]) => [
		id,
		define(`${id}-face`, s.path, {
			...s.eyes,
			spacing: NARROW_FACE[id as NewBody] ?? FACE_SPACING,
		}),
	])
) as Record<NewBody, AvatarDefinition>;
