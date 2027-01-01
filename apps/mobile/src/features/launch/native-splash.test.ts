import fs from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";
import { expect, it } from "vitest";
import { GATHERED, LOOSE_BOX } from "@/lib/loose-dots/loose-dots";
import { NATIVE_SPLASH } from "../../../native-splash";
import { GROUND } from "./dots/launch-palette";

const css = fs.readFileSync(
	path.resolve(import.meta.dirname, "../../global.css"),
	"utf8"
);
const hex = (rgb: readonly number[]) =>
	`#${rgb.map((c) => c.toString(16).padStart(2, "0")).join("")}`;

it("draws the native splash the size and colour the cover takes over at", () => {
	expect(NATIVE_SPLASH.imageWidth).toBe(LOOSE_BOX);
	expect(NATIVE_SPLASH.android.imageWidth).toBe(GATHERED.box);
	expect(NATIVE_SPLASH.backgroundColor.toLowerCase()).toBe(hex(GROUND.light));
	expect(NATIVE_SPLASH.dark.backgroundColor.toLowerCase()).toBe(
		hex(GROUND.dark)
	);
	expect(css).toContain(`--color-launch-light: ${hex(GROUND.light)};`);
	expect(css).toContain(`--color-launch-dark: ${hex(GROUND.dark)};`);
});

it.each([
	["light", NATIVE_SPLASH.image],
	["dark", NATIVE_SPLASH.dark.image],
] as const)(
	"paints the %s still on the ground, with no clear pixels",
	(scheme, image) => {
		const file = fs.readFileSync(
			path.resolve(import.meta.dirname, "../../..", image)
		);
		const stride = file.readUInt32BE(16) * 4 + 1;
		const data = file.indexOf("IDAT") + 4;
		const rows = inflateSync(
			file.subarray(data, data + file.readUInt32BE(data - 8))
		);
		expect([...rows.subarray(1, 5)]).toEqual([...GROUND[scheme], 255]);
		// `scripts/png.ts` stores each pixel as its change from its neighbours, so an alpha that
		// is 255 throughout is 0 after the first.
		const changes = rows.filter(
			(_, i) => i > 4 && i % stride > 0 && (i % stride) % 4 === 0
		);
		expect(changes.some((change) => change !== 0)).toBe(false);
	}
);
