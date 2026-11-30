import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

/**
 * Draws the Android widget's colour fields and Flux's glow as PNGs in
 * `assets/images/widget/`. Glance can't draw gradients, so the frosted look's
 * field (three soft glows over a base, which iOS draws itself) ships as one
 * small image per headline colour and scheme, stretched over the widget.
 * The colours repeat `tones` in `src/lib/widgets/xolace-widget.ios.tsx`
 * (a widget layout can't import them): change both, then `bun run widget-art`.
 */

const BASE = { dark: "#171226", light: "#EFE9F8" } as const;
const TONES = {
	dusk: {
		dark: ["#6b4ee6", "#ec7a66", "#2d5fa8"],
		light: ["#cdbdff", "#ffc7b3", "#bcd6ff"],
	},
	ember: {
		dark: ["#f5934f", "#f5b04f", "#a8456b"],
		light: ["#ffc08a", "#ffd9a0", "#f7a6c1"],
	},
	frost: {
		dark: ["#3f7cc4", "#7fb0e8", "#6b4ee6"],
		light: ["#a9d0ff", "#c8b8ff", "#b5f0e0"],
	},
	gold: {
		dark: ["#e8b93c", "#f5d27a", "#5cc9a7"],
		light: ["#ffe08a", "#ffd0a8", "#b6ecd8"],
	},
	lavender: {
		dark: ["#8f6dff", "#c9a8ff", "#4b3bb8"],
		light: ["#b9a4ff", "#ffc9e6", "#9cc6ff"],
	},
	rose: {
		dark: ["#ec7a66", "#f5b04f", "#7a3d9c"],
		light: ["#ffb3a3", "#ffd59a", "#d7b8ff"],
	},
} as const;
// Where each glow sits (0–1 of the widget), as on iOS, and how far it reaches
// (of the side). Small: the field is stretched, and its soft edges upscale well.
const GLOW_CENTRES = [
	{ x: 0.15, y: 0.18 },
	{ x: 0.95, y: 0.24 },
	{ x: 0.58, y: 0.98 },
] as const;
const FIELD_RADIUS = 0.66;
const FIELD_SIDE = 128;
// Flux's glow: white, fading out, centred where Flux stands when the image
// sits in a right-hand corner. It also fades to nothing at every edge of the
// image (over the outer `FLUX_GLOW_EDGE` of the side), so wherever it sits it
// never shows a box. The layout sets its opacity.
const FLUX_GLOW_SIDE = 128;
const FLUX_GLOW_CENTRE = { x: 0.7, y: 0.64 };
const FLUX_GLOW_RADIUS = 0.56;
const FLUX_GLOW_EDGE = 0.3;

const BYTE = 255;
const BYTE_VALUES = 256;
const PAETH = 4;

function chunk(type: string, data: Uint8Array): Buffer {
	const head = Buffer.alloc(8);
	head.writeUInt32BE(data.length, 0);
	head.write(type, 4, "ascii");
	const body = Buffer.concat([head.subarray(4), data]);
	const tail = Buffer.alloc(4);
	tail.writeUInt32BE(crc32(body), 0);
	return Buffer.concat([head.subarray(0, 4), body, tail]);
}

function paeth(left: number, up: number, upLeft: number): number {
	const p = left + up - upLeft;
	const toLeft = Math.abs(p - left);
	const toUp = Math.abs(p - up);
	const toUpLeft = Math.abs(p - upLeft);
	if (toLeft <= toUp && toLeft <= toUpLeft) {
		return left;
	}
	return toUp <= toUpLeft ? up : upLeft;
}

/** An 8-bit RGBA PNG of `pixels` (row by row, 4 bytes each). */
function png(width: number, height: number, pixels: Uint8Array): Buffer {
	const stride = width * 4;
	const filtered = new Uint8Array(height * (stride + 1));
	for (let y = 0; y < height; y += 1) {
		filtered[y * (stride + 1)] = PAETH;
		for (let x = 0; x < stride; x += 1) {
			const at = y * stride + x;
			const left = x >= 4 ? (pixels[at - 4] ?? 0) : 0;
			const up = y > 0 ? (pixels[at - stride] ?? 0) : 0;
			const upLeft = x >= 4 && y > 0 ? (pixels[at - stride - 4] ?? 0) : 0;
			const difference = (pixels[at] ?? 0) - paeth(left, up, upLeft);
			filtered[y * (stride + 1) + 1 + x] =
				(difference + BYTE_VALUES) % BYTE_VALUES;
		}
	}
	const header = Buffer.alloc(13);
	header.writeUInt32BE(width, 0);
	header.writeUInt32BE(height, 4);
	header[8] = 8; // bit depth
	header[9] = 6; // RGBA
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk("IHDR", header),
		chunk("IDAT", deflateSync(filtered, { level: 9 })),
		chunk("IEND", new Uint8Array()),
	]);
}

const rgb = (hex: string) =>
	[1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / BYTE);

/** How much of a glow reaches `distance` (0–1 of its radius): 1 at its centre, 0 past it. */
const reach = (distance: number) => Math.max(0, 1 - distance);

/** 0 at an image's edge, easing to 1 `FLUX_GLOW_EDGE` (of the side) in. */
function edgeFade(x: number, y: number): number {
	const t = Math.min(1, Math.min(x, 1 - x, y, 1 - y) / FLUX_GLOW_EDGE);
	return t * t * (3 - 2 * t);
}

function field(base: string, glows: readonly string[]): Buffer {
	const side = FIELD_SIDE;
	const pixels = new Uint8Array(side * side * 4);
	const colours = glows.map(rgb);
	for (let y = 0; y < side; y += 1) {
		for (let x = 0; x < side; x += 1) {
			let [r = 0, g = 0, b = 0] = rgb(base);
			// Later glows draw over earlier ones, as the iOS ZStack does.
			for (const [index, centre] of GLOW_CENTRES.entries()) {
				const [gr = 0, gg = 0, gb = 0] = colours[index] ?? [];
				const distance =
					Math.hypot((x + 0.5) / side - centre.x, (y + 0.5) / side - centre.y) /
					FIELD_RADIUS;
				const alpha = reach(distance);
				r = r * (1 - alpha) + gr * alpha;
				g = g * (1 - alpha) + gg * alpha;
				b = b * (1 - alpha) + gb * alpha;
			}
			pixels.set(
				[r, g, b].map((channel) => Math.round(channel * BYTE)).concat(BYTE),
				(y * side + x) * 4
			);
		}
	}
	return png(side, side, pixels);
}

function fluxGlow(): Buffer {
	const side = FLUX_GLOW_SIDE;
	const pixels = new Uint8Array(side * side * 4);
	for (let y = 0; y < side; y += 1) {
		for (let x = 0; x < side; x += 1) {
			const u = (x + 0.5) / side;
			const v = (y + 0.5) / side;
			const distance =
				Math.hypot(u - FLUX_GLOW_CENTRE.x, v - FLUX_GLOW_CENTRE.y) /
				FLUX_GLOW_RADIUS;
			const alpha = reach(distance) * edgeFade(u, v);
			pixels.set(
				[BYTE, BYTE, BYTE, Math.round(alpha * BYTE)],
				(y * side + x) * 4
			);
		}
	}
	return png(side, side, pixels);
}

const folder = join(import.meta.dirname, "..", "assets/images/widget");
for (const [name, tone] of Object.entries(TONES)) {
	for (const scheme of ["dark", "light"] as const) {
		writeFileSync(
			join(folder, `field-${name}-${scheme}.png`),
			field(BASE[scheme], tone[scheme])
		);
	}
}
writeFileSync(join(folder, "flux-glow.png"), fluxGlow());
process.stdout.write(
	"gen-widget-art: wrote the Android widget's fields and Flux's glow.\n"
);
