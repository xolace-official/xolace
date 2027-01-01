import fs from "node:fs";
import path from "node:path";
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
