import { describe, expect, it } from "vitest";
import { camperTagOf, generateCamperTag } from "./camperTag";

const SHAPE = /^[A-Z0-9]{4}$/;

describe("generateCamperTag", () => {
	it("never returns a taken tag", () => {
		const taken = new Set<string>();
		for (const a of "AB") {
			for (const b of "AB") {
				for (const c of "AB") {
					for (const d of "AB") {
						taken.add(a + b + c + d);
					}
				}
			}
		}
		for (let i = 0; i < 200; i++) {
			const tag = generateCamperTag(taken);
			expect(tag).toMatch(SHAPE);
			expect(taken.has(tag)).toBe(false);
		}
	});
});

describe("camperTagOf", () => {
	it("keeps a new draw off a legacy row's visible name", () => {
		const rows = [
			{ _id: "kd7abc4f2a" },
			{ _id: "kd7abcbbbb", camperTag: "CCCC" },
		];
		const taken = rows.map(camperTagOf);
		expect(taken).toEqual(["4F2A", "CCCC"]);
		for (let i = 0; i < 200; i++) {
			expect(taken).not.toContain(generateCamperTag(taken));
		}
	});
});
