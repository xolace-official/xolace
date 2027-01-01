import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { GROUND } from "../src/features/launch/dots/launch-palette.ts";
import {
	BLUE,
	GREEN,
	LOOSE,
	LOOSE_BOX,
	looseDots,
	placeLoose,
	RADIUS,
	RED,
} from "../src/lib/loose-dots/loose-dots.ts";
import { png } from "./png.ts";

/**
 * Draws the native splash's still picture, one per scheme, in `assets/images/launch/`:
 * the loose dots before they start to drift, on the splash's own ground. No pixel is
 * clear: Expo's resize darkens half-clear edges, which would rim every dot. Run
 * `bun run launch-art` after changing `src/lib/loose-dots/loose-dots.ts` or the ground;
 * the new picture needs a new native build.
 */

/** Three pixels a point: the sharpest an iPhone shows. */
const PIXELS = 3;
const BYTE = 255;

function still(scheme: "light" | "dark"): Buffer {
	const side = LOOSE_BOX * PIXELS;
	const pixels = new Uint8Array(side * side * 4);
	for (let o = 0; o < pixels.length; o += 4) {
		pixels.set([...GROUND[scheme], BYTE], o);
	}
	const dots = looseDots(scheme);
	const at = new Float32Array((dots.length / LOOSE) * 2);
	placeLoose(dots, 0, 1, at);
	for (let i = 0; i < at.length / 2; i += 1) {
		const k = i * LOOSE;
		const cx = side / 2 + (at[i * 2] ?? 0) * PIXELS;
		const cy = side / 2 + (at[i * 2 + 1] ?? 0) * PIXELS;
		const r = (dots[k + RADIUS] ?? 0) * PIXELS;
		const color = [RED, GREEN, BLUE].map((c) => dots[k + c] ?? 0);
		for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y += 1) {
			for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x += 1) {
				const far = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
				const cover = Math.min(1, Math.max(0, r + 0.5 - far));
				if (cover === 0) {
					continue;
				}
				// A later dot is drawn over an earlier one, as the cover draws them.
				const o = (y * side + x) * 4;
				for (const [c, value] of color.entries()) {
					const was = pixels[o + c] ?? 0;
					pixels[o + c] = Math.round(was + (value - was) * cover);
				}
			}
		}
	}
	return png(side, side, pixels);
}

const folder = join(import.meta.dirname, "..", "assets/images/launch");
for (const scheme of ["dark", "light"] as const) {
	writeFileSync(join(folder, `dots-${scheme}.png`), still(scheme));
}
process.stdout.write("gen-launch-art: wrote the native splash's dots.\n");
