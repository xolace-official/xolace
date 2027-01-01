import { describe, expect, it } from "vitest";
import { BOARD } from "../first-run-motion";
import { AT, DOTS, formation, PART, SHAPE, STRIDE } from "./formations";

const shapes = Object.entries(SHAPE);

describe("formations", () => {
	it.each(shapes)("%s uses every dot, all on the board", (_, shape) => {
		const f = formation(shape);
		expect(f).toHaveLength(DOTS * STRIDE);
		for (let i = 0; i < f.length; i += STRIDE) {
			expect(f[i + AT.x]).toBeGreaterThan(-1);
			expect(f[i + AT.x]).toBeLessThan(BOARD.w + 1);
			expect(f[i + AT.y]).toBeGreaterThan(40);
			expect(f[i + AT.y]).toBeLessThan(500);
			expect(f[i + AT.radius]).toBeGreaterThan(0);
		}
	});

	it("keeps one dot for each place beside Flux, so the unlit seat isn't patchy", () => {
		const f = formation(SHAPE.beside);
		const places = new Set<string>();
		let you = 0;
		for (let i = 0; i < f.length; i += STRIDE) {
			places.add(`${f[i + AT.x]},${f[i + AT.y]}`);
			you += f[i + AT.part] === PART.you ? 1 : 0;
		}
		expect(places.size).toBe(DOTS);
		expect(you).toBe(736);
	});
});
