import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import {
	FONT_NAMES,
	RADIUS_NAMES,
	SHADOW_NAMES,
	SPACING_NAMES,
	TYPE_NAMES,
} from "./cn";

const src = join(import.meta.dirname, "..");
const heroTheme = join(
	dirname(createRequire(import.meta.url).resolve("heroui-native/package.json")),
	"src/styles/theme.css"
);
const css = [
	join(src, "global.css"),
	join(src, "themes/themes.generated.css"),
	join(src, "themes/type.generated.css"),
	heroTheme,
]
	.map((f) => readFileSync(f, "utf8"))
	.join("\n");

const declared = (namespace: string) => [
	...new Set(
		[...css.matchAll(new RegExp(`--${namespace}-([a-z0-9-]+):`, "g"))].map(
			(m) => m[1]
		)
	),
];
const TSHIRT_RADIUS = /^(\d?x[sl]|sm|md|lg)$/;

describe("cn", () => {
	it("knows every font, type, radius, spacing and shadow token in the CSS", () => {
		expect(new Set(FONT_NAMES)).toEqual(new Set(declared("font")));
		expect(TYPE_NAMES.map((n) => `type-${n}`).sort()).toEqual(
			[...css.matchAll(/@utility (type-[a-z0-9-]+)/g)].map((m) => m[1]).sort()
		);
		const radii = [
			...[...css.matchAll(/@utility rounded-([a-z]+)/g)].map((m) => m[1]),
			...declared("radius").filter((n) => !TSHIRT_RADIUS.test(n)),
		];
		expect(new Set(RADIUS_NAMES)).toEqual(new Set(radii));
		expect(new Set(SPACING_NAMES)).toEqual(new Set(declared("spacing")));
		expect(SHADOW_NAMES).toEqual(expect.arrayContaining(declared("shadow")));
	});
});
