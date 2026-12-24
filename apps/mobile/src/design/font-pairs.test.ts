import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXED_FACES, FONT_PAIR_IDS, pairFaces } from "./font-pairs";

const root = join(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(join(root, path), "utf8");

const PACKAGE_OF: Record<string, string> = {
	AtkinsonHyperlegibleNext: "atkinson-hyperlegible-next",
	BricolageGrotesque: "bricolage-grotesque",
	DMSans: "dm-sans",
	Figtree: "figtree",
	Literata: "literata",
	Newsreader: "newsreader",
	Nunito: "nunito",
	SpaceGrotesk: "space-grotesk",
};
const FACE_KEY = /^([A-Za-z]+)_(\d+\w+?)(_Italic)?$/;

function fontFile(face: string): string {
	const m = face.match(FACE_KEY);
	if (!m) {
		throw new Error(`not a useFonts key: ${face}`);
	}
	const [, family, weight, italic = ""] = m;
	return join(
		root,
		"node_modules/@expo-google-fonts",
		PACKAGE_OF[family] ?? family,
		`${weight}${italic}`,
		`${face}.ttf`
	);
}

const sources = read("src/design/font-sources.ts");

describe("font pairs", () => {
	it("every face a pair, or a fixed face needs has a source and a file", () => {
		const needed = new Set([
			...FONT_PAIR_IDS.flatMap(pairFaces),
			...Object.values(FIXED_FACES),
		]);
		for (const face of needed) {
			expect(sources, face).toMatch(
				new RegExp(`import \\{ ${face} \\} from "@expo-google-fonts/`)
			);
			expect(sources, face).toContain(`\t${face},`);
			expect(existsSync(fontFile(face)), fontFile(face)).toBe(true);
		}
	});
});
