// Building blocks for body outlines in the engine's 0..100 box. Outlines wind clockwise and
// holes counter-clockwise (screen coordinates, y down): the engine turns each clockwise subpath
// into a part and cuts the counter-clockwise ones out of it.

const KAPPA = 0.5523;
const CENTER = 50;
const NUMBER = /-?\d+(\.\d+)?/g;

const n = (v: number) => Number(v.toFixed(2));

/** A rounded rectangle, clockwise. */
export function rrect(x: number, y: number, w: number, h: number, r: number) {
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
export function circle(cx: number, cy: number, r: number, hole = false) {
	const s = hole ? 0 : 1;
	return `M${n(cx - r)} ${n(cy)}A${r} ${r} 0 1 ${s} ${n(cx + r)} ${n(cy)}A${r} ${r} 0 1 ${s} ${n(cx - r)} ${n(cy)}Z`;
}

/** A stalk from (x1, y1) to (x2, y2), `w` wide, as a clockwise quad. */
export function stalk(
	x1: number,
	y1: number,
	x2: number,
	y2: number,
	w: number
) {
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

/** Scale every number of an outline about the box's centre (for absolute commands only). */
export function fitAbout(d: string, k: number) {
	return d.replace(NUMBER, (v) =>
		((Number(v) - CENTER) * k + CENTER).toFixed(2)
	);
}

/** A y (or x) moved the way `fitAbout` moves it. */
export const fitAt = (v: number, k: number) => (v - CENTER) * k + CENTER;
