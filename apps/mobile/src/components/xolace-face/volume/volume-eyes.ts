// Where a volume body's eyes sit this frame (on their tangent planes, ordered by depth), and the
// full face painted on them. Worklets, every frame; the rules follow open-bot-avatar's render.ts
// (MIT, © 2026 Dominik Scholz).
import type { SkCanvas } from "@shopify/react-native-skia";
import type { Pose } from "../pose";
import type { EyeSpot } from "./eye-marks";
import { type FullFace, paintFaceEye, paintFaceMouth } from "./full-face";
import type { PreparedVolume } from "./prepare";
import { eyeVisible, type View } from "./view";
import type { VolumePose } from "./volume-pose";

const EYE_W = 4;
const GAZE_X = 1.5;
const GAZE_Y = 1.1;
const ARC_REACH = 1.02;
const MIN_OPEN = 0.09;
const PILL_MIN = 0.55;
const SHIFT = 0.18;
const FOLLOW = 0.6;
const FACE_GAZE_X = 2;
const FACE_GAZE_Y = 1.6;

/** One visible eye this frame: its mark, its depth for ordering, and its gaze offset. */
export interface EyeAt {
	depth: number;
	dx: number;
	dy: number;
	idx: number;
	spot: EyeSpot;
}

/** The eyes that face the viewer, back one first. */
export function eyesOf(
	prep: PreparedVolume,
	vp: VolumePose,
	v: View,
	zStack: boolean
): EyeAt[] {
	"worklet";
	const e = prep.eyes;
	const s = e.w / EYE_W;
	const dx = vp.gazeX * (vp.gazeX >= 0 ? e.right : e.left) * GAZE_X * s;
	const dy = vp.gazeY * (vp.gazeY >= 0 ? e.down : e.up) * GAZE_Y * s;
	const open = Math.max(e.h * Math.max(MIN_OPEN, vp.open), e.w * PILL_MIN);
	const out: EyeAt[] = [];
	for (let idx = 0; idx < 2; idx++) {
		const plane = e.planes[idx];
		if (!eyeVisible(v, plane)) {
			continue;
		}
		const [x, y] = e.centers[idx];
		const halfW = e.w * (vp.arc > 0 ? ARC_REACH : 0.5);
		const xDepth = -v.sY * v.cP;
		const z = plane.z + dx * plane.dzdx + dy * plane.dzdy;
		const depth = zStack
			? v.facing * z +
				Math.abs(v.facing) *
					(Math.abs(plane.dzdx) * halfW + (Math.abs(plane.dzdy) * e.h) / 2)
			: xDepth * (x + dx) + Math.abs(xDepth) * halfW;
		const spot = {
			arc: vp.arc,
			h: e.h,
			open,
			shift: (e.h - open) * SHIFT,
			w: e.w,
			x: x + dx,
			y: y + dy,
		};
		out.push({ depth: depth + 1e-6, dx, dy, idx, spot });
	}
	if (out.length === 2 && out[1].depth < out[0].depth) {
		out.reverse();
	}
	return out;
}

/** The full face on one eye's plane; `mouth` on the front eye. */
export function paintFace(
	canvas: SkCanvas,
	prep: PreparedVolume,
	eye: EyeAt,
	mouth: boolean,
	pose: Pose,
	face: FullFace
) {
	"worklet";
	const [cx, cy] = prep.eyes.centers[eye.idx];
	const g = {
		gx: Math.min(1, Math.max(-1, pose.gazeX + eye.dx / FACE_GAZE_X)),
		gy: Math.min(1, Math.max(-1, pose.gazeY + eye.dy / FACE_GAZE_Y)),
		open: Math.min(1.1, Math.max(0, pose.eyeOpen)),
		shape: Math.min(1, Math.max(0, pose.eyeShape)),
	};
	const k = prep.faceScale;
	paintFaceEye(
		canvas,
		{
			cx: cx + eye.dx * FOLLOW,
			cy: cy + eye.dy * FOLLOW,
			k,
			side: eye.idx ? 1 : -1,
		},
		g,
		pose,
		face
	);
	if (mouth) {
		const [a, b] = prep.eyes.centers;
		paintFaceMouth(
			canvas,
			{
				cx: (a[0] + b[0]) / 2 + eye.dx * FOLLOW,
				cy: (a[1] + b[1]) / 2 + eye.dy * FOLLOW,
				k,
			},
			pose,
			face
		);
	}
}
