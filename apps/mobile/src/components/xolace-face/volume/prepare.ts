// A body's volume as a frame worklet reads it: the geometry built ahead of time (built/), the
// eyes for the face mode, and the body's face extras. Plain data only: the Skia paths are made
// on the UI thread (ui-skia.ts), since Skia objects made on JS and captured by more than one
// worklet stopped drawing.
import type { BuiltEyes, BuiltVolume, Point } from "./built-volume";
import {
	type BodyName,
	type FaceMode,
	faceScaleOf,
	hasBeak,
} from "./companions";
import type { StackSlices } from "./stack-slices";

export type { Point } from "./built-volume";

export interface PreparedVolume {
	base: Point;
	beak: boolean;
	d: string[];
	evenOdd: number[];
	eyes: BuiltEyes;
	/** The full face's kit units to face units. */
	faceScale: number;
	/** Names the body's paths in the UI thread's cache. */
	key: BodyName;
	pivot: Point;
	x: StackSlices;
	z: StackSlices;
}

// Required on first use, so a body nobody shows costs nothing at launch.
const BUILT: Record<BodyName, () => BuiltVolume> = {
	cloud: () => require("./built/cloud.generated.json"),
	flame: () => require("./built/flame.generated.json"),
	lantern: () => require("./built/lantern.generated.json"),
	owl: () => require("./built/owl.generated.json"),
	snail: () => require("./built/snail.generated.json"),
	sprout: () => require("./built/sprout.generated.json"),
	teacup: () => require("./built/teacup.generated.json"),
};

const prepared = new Map<string, PreparedVolume>();

/** A body's prepared volume for a face mode, kept for the app's life. */
export function prepareVolume(body: BodyName, face: FaceMode): PreparedVolume {
	const key = `${body}-${face}`;
	let hit = prepared.get(key);
	if (!hit) {
		const built = BUILT[body]();
		hit = {
			base: built.base,
			beak: hasBeak(body),
			d: built.d,
			evenOdd: built.evenOdd,
			eyes: built.eyes[face],
			faceScale: faceScaleOf(body),
			key: body,
			pivot: built.pivot,
			x: built.x,
			z: built.z,
		};
		prepared.set(key, hit);
	}
	return hit;
}
