import { describe, expect, it } from "vitest";
import { beakShape } from "./beak-shape";
import {
	BODY_NAMES,
	type BodyName,
	definitionOf,
	type FaceMode,
	HIDDEN_BODIES,
	hasBeak,
	LINEUP,
	paletteOf,
} from "./companions";
import { isInside } from "./engine/path.ts";
import { analyzeBody, drawnEyesFit, HAPPY_ARC } from "./engine/validate.ts";
import { buildVolume, MAX_PART_DEPTH } from "./engine/volume.ts";

const MODES: FaceMode[] = ["eyes", "full"];
const KINDS = ["inflate", "revolve-x", "revolve-y"];

const built = new Map<string, ReturnType<typeof buildVolume>>();
function volumeOf(body: BodyName, face: FaceMode) {
	const key = `${body}-${face}`;
	let vol = built.get(key);
	if (!vol) {
		const def = definitionOf(body, face);
		vol = buildVolume(def, 1, analyzeBody(def.body.path));
		built.set(key, vol);
	}
	return vol;
}

describe("companions", () => {
	it("splits every body into the lineup or the hidden ones, once", () => {
		const all = [...LINEUP, ...HIDDEN_BODIES];
		expect(new Set(all).size).toBe(all.length);
		expect([...all].sort()).toEqual([...BODY_NAMES].sort());
		expect(HIDDEN_BODIES).toEqual(["owl", "snail"]);
	});

	it("gives only the owl a beak", () => {
		expect(BODY_NAMES.filter(hasBeak)).toEqual(["owl"]);
	});

	it("gives each lineup body its own colour", () => {
		expect(new Set(LINEUP.map(paletteOf)).size).toBe(LINEUP.length);
	});

	describe.each(BODY_NAMES)("%s", (body) => {
		it.each(MODES)("validates with the %s face", (face) => {
			expect(() => definitionOf(body, face)).not.toThrow();
		});

		it("builds parts of a known kind, with depth and slices", () => {
			for (const part of volumeOf(body, "eyes").parts) {
				expect(KINDS).toContain(part.kind);
				expect(part.depth).toBeGreaterThan(0);
				// Revolved parts are as deep as they are wide; inflated ones are capped.
				if (part.kind === "inflate") {
					expect(part.depth).toBeLessThanOrEqual(MAX_PART_DEPTH);
				}
				expect(part.zSlices.length).toBeGreaterThan(0);
				expect(part.xSlices.length).toBeGreaterThan(0);
			}
		});

		it.each(MODES)(
			"sits the %s face's eyes on the front of their host part",
			(face) => {
				const def = definitionOf(body, face);
				const vol = volumeOf(body, face);
				const host = vol.parts[vol.eyePart];
				for (const plane of vol.eyePlanes) {
					expect(isInside(host.polys, plane.x, plane.y)).toBe(true);
					expect(plane.z).toBeGreaterThan(0);
				}
				if (face === "eyes") {
					const drawn = { ...def.eyes, scale: vol.eyeScale };
					expect(drawnEyesFit(host.polys, drawn, 0, 0, 0)).toBeNull();
				}
			}
		);
	});

	it("puts the owl's beak under its happy arcs, inside the body", () => {
		const vol = volumeOf("owl", "eyes");
		const [a] = vol.eyePlanes;
		const w = 4 * vol.eyeScale;
		const h = 11 * vol.eyeScale;
		const arcBottom = a.y + HAPPY_ARC.base * h + (HAPPY_ARC.stroke * w) / 2;
		const beak = beakShape([
			[vol.eyePlanes[0].x, vol.eyePlanes[0].y],
			[vol.eyePlanes[1].x, vol.eyePlanes[1].y],
		]);
		// The top edge's highest point: the quadratic's middle.
		expect(beak.top + beak.lip / 3).toBeGreaterThan(arcBottom);
		const host = vol.parts[vol.eyePart];
		expect(isInside(host.polys, beak.x, beak.tip)).toBe(true);
	});
});
