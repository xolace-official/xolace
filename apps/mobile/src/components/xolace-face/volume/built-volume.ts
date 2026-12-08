// Builds a body's volume as plain data, ahead of time: the engine's cross-sections as SVG path
// strings and the numbers a frame worklet walks. `bun run flux-volumes` writes them to
// `built/<body>.generated.json`, so the app never runs the engine (100+ ms of JS per body).
// The slices depend only on the outline; the eyes differ by face mode, so both are kept.
import { type BodyName, definitionOf, type FaceMode } from "./companions";
import { analyzeBody, eyeCenters, gazeRange } from "./engine/validate.ts";
import {
	buildVolume,
	type EyePlane,
	type VolumeSlice,
} from "./engine/volume.ts";
import { type StackSlices, stackSlices } from "./stack-slices";

export type Point = [number, number];

export type BuiltEyes = {
	centers: [Point, Point];
	planes: [EyePlane, EyePlane];
	/** Drawn eye size at rest, face units. */
	w: number;
	h: number;
	/** How far each eye may travel, as shares of the engine's gaze reach. */
	left: number;
	right: number;
	up: number;
	down: number;
};

export type BuiltVolume = {
	body: BodyName;
	/** Distinct cross-section outlines; a stack's `path` indexes them. */
	d: string[];
	/** 1 where an outline fills even-odd (it has holes). */
	evenOdd: number[];
	z: StackSlices;
	x: StackSlices;
	/** Body box: the centre the view turns about, and the base it hops and rolls on. */
	pivot: Point;
	base: Point;
	eyes: Record<FaceMode, BuiltEyes>;
};

const EYE_W = 4;
const EYE_H = 11;
const DIGITS = 1e4;
const round = (n: number) => Math.round(n * DIGITS) / DIGITS;
const roundPlane = (p: EyePlane): EyePlane => ({
	dzdx: round(p.dzdx),
	dzdy: round(p.dzdy),
	x: round(p.x),
	y: round(p.y),
	z: round(p.z),
});

function eyesOf(body: BodyName, face: FaceMode): BuiltEyes {
	const def = definitionOf(body, face);
	const analysis = analyzeBody(def.body.path);
	const vol = buildVolume(def, 1, analysis);
	const range = gazeRange(analysis.polys, { ...def.eyes, scale: vol.eyeScale });
	const [a, b] = vol.eyePlanes;
	return {
		centers: eyeCenters(def.eyes),
		down: round(range.down),
		h: round(EYE_H * vol.eyeScale),
		left: round(range.left),
		planes: [roundPlane(a), roundPlane(b)],
		right: round(range.right),
		up: round(range.up),
		w: round(EYE_W * vol.eyeScale),
	};
}

function roundStack(s: StackSlices): StackSlices {
	return { ...s, at: s.at.map(round), inset: s.inset.map(round) };
}

/** Run the engine for one body (both face modes). Slow: a script and a test call it. */
export function buildBody(body: BodyName): BuiltVolume {
	const def = definitionOf(body, "eyes");
	const vol = buildVolume(def, 1, analyzeBody(def.body.path));
	const d: string[] = [];
	const evenOdd: number[] = [];
	const index = new Map<string, number>();
	const add = (s: VolumeSlice) => {
		const key = `${s.evenOdd ? 1 : 0}${s.d}`;
		let at = index.get(key);
		if (at === undefined) {
			at = d.length;
			d.push(s.d);
			evenOdd.push(s.evenOdd ? 1 : 0);
			index.set(key, at);
		}
		return at;
	};
	const z = stackSlices(
		vol.parts.map((p) => p.zSlices),
		add
	);
	const x = stackSlices(
		vol.parts.map((p) => p.xSlices),
		add
	);
	const box = vol.bounds;
	return {
		base: [round((box.minX + box.maxX) / 2), round(box.maxY)],
		body,
		d,
		evenOdd,
		eyes: { eyes: eyesOf(body, "eyes"), full: eyesOf(body, "full") },
		pivot: [round((box.minX + box.maxX) / 2), round((box.minY + box.maxY) / 2)],
		x: roundStack(x),
		z: roundStack(z),
	};
}

/** The generated file's text for a body. */
export const renderBuilt = (body: BodyName) =>
	`${JSON.stringify(buildBody(body))}\n`;
