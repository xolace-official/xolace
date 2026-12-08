// PROTOTYPE (proto/flux-volume): puts the face kit's features where the engine's eyes are.
// Each eye is painted in its own face-plane matrix (the caller has concatenated it), so the face
// turns with the body and an eye goes when the surface under it turns away. The mouth rides the
// last eye painted.
import type { Pose } from "../pose";
import type { AvatarFrame, EyeMark } from "./engine/render.ts";
import { EYE_H, EYE_W } from "./engine/validate.ts";
import {
	type FaceGeo,
	type FaceStyle,
	paintKitEye,
	paintKitMouth,
} from "./paint-face";

type Point = readonly [number, number];

export type FaceFrame = {
	style: FaceStyle;
	/** The face kit's pose, eased by the caller. */
	pose: Pose;
	/** Where the eyes rest, face coordinates (the definition's eye centres). */
	centers: readonly [Point, Point];
	/** Kit units to face units. */
	k: number;
};

/** How far the whole eye follows the engine's gaze; the pupil does the rest. */
const FOLLOW = 0.6;
const GAZE_X_UNITS = 2;
const GAZE_Y_UNITS = 1.6;
const MIN_OPEN = 0.55;

const clamp = (v: number, lo: number, hi: number) =>
	Math.min(hi, Math.max(lo, v));

/** 0 shut .. 1 open, from the engine's blink and squint on a plain eye. */
function openOf(mark: EyeMark): number | null {
	if (mark.shape !== "pill") {
		return null;
	}
	const w = mark.width;
	const h = (EYE_H * w) / EYE_W;
	return clamp((mark.height - MIN_OPEN * w) / (h - MIN_OPEN * w), 0, 1);
}

function geoFor(mark: EyeMark, dx: number, dy: number, pose: Pose): FaceGeo {
	const open = openOf(mark);
	const arc = mark.shape === "arc";
	return {
		asym: pose.browAsym,
		brow: pose.brow,
		cheeks: clamp(pose.cheeks, 0, 1),
		gx: clamp(pose.gazeX + dx / GAZE_X_UNITS, -1, 1),
		gy: clamp(pose.gazeY + dy / GAZE_Y_UNITS, -1, 1),
		lift: pose.browLift,
		mouth: pose.mouth,
		mouthOpen: pose.mouthOpen,
		open: clamp(pose.eyeOpen * (open ?? (arc ? 1 : MIN_OPEN)), 0, 1.1),
		shape: arc ? 1 : clamp(pose.eyeShape, 0, 1),
	};
}

export function paintFaceEye(
	canvas: Parameters<typeof paintKitEye>[0],
	frame: AvatarFrame,
	key: "eye-0" | "eye-1",
	mark: EyeMark,
	face: FaceFrame,
	withMouth: boolean
) {
	const idx = key === "eye-1" ? 1 : 0;
	const { dx = 0, dy = 0 } = frame.surface.eyes[idx] ?? {};
	const g = geoFor(mark, dx, dy, face.pose);
	const [cx, cy] = face.centers[idx];
	paintKitEye(
		canvas,
		{
			cx: cx + dx * FOLLOW,
			cy: cy + dy * FOLLOW,
			k: face.k,
			side: idx ? 1 : -1,
		},
		g,
		face.style
	);
	if (withMouth) {
		const [a, b] = face.centers;
		paintKitMouth(
			canvas,
			{
				cx: (a[0] + b[0]) / 2 + dx * FOLLOW,
				cy: (a[1] + b[1]) / 2 + dy * FOLLOW,
				k: face.k,
			},
			g,
			face.style
		);
	}
}
