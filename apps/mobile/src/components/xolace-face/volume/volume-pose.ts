// How the volume body stands this frame, from the face kit's pose (what callers set through
// useFace) on top of the engine's resting motion: it breathes, sways and looks around. Talk's
// states add their own motion (see acts.ts). Worklets: this runs on the UI thread every frame.
import type { Pose } from "../pose";
import { ACT_COUNT, type ActMotion, actMotion } from "./acts";

export interface VolumePose {
	/** 0 the plain pill eyes, 1 the happy arcs. */
	arc: number;
	/** Where the eyes look, -1..1 each way (x right, y down). */
	gazeX: number;
	gazeY: number;
	/** Up is negative, face units. */
	lift: number;
	/** 0 shut .. 1 open. */
	open: number;
	pitch: number;
	/** In-plane rotation, degrees. */
	roll: number;
	sx: number;
	sy: number;
	/** View rotation, radians. */
	yaw: number;
}

export interface MotionInput {
	/** Talk's state now, the one before it, and how far the change is (0..1). */
	act: number;
	actFrom: number;
	actT: number;
	/** Seconds on the shared clock (frozen under reduced motion). */
	clock: number;
	hop: number;
	nod: number;
	pose: Pose;
	reduced: boolean;
	seed: number;
}

const TAU = Math.PI * 2;
/** The engine's resting view: turned a little and seen a little from above. */
const BASE_YAW = -0.3;
const BASE_PITCH = 0.2;
const PHASE_S = 10;
const LOOK_YAW = 0.2;
const LOOK_PITCH = 0.1;
const LEAN_PITCH = 0.35;
const NOD_PITCH = 0.18;
const NOD_DROP = 1.2;
const HOP_RISE = 8;
const HOP_STRETCH = 0.05;
const TILT_DEG = 12;
const FIDGET_HZ = 4.7;
const FIDGET_DEG = 2.5;
const SQUASH = 0.08;
const WANDER = 0.6;
const ARC_FROM = 0.45;
const ARC_SPAN = 0.3;
const MAX_OPEN = 1.1;

const clamp = (v: number, lo: number, hi: number) => {
	"worklet";
	return Math.min(hi, Math.max(lo, v));
};

/** Stateless hash noise in [0, 1), the engine's. */
function noise(seed: number, n: number): number {
	"worklet";
	let h = (seed ^ Math.imul(n | 0, 0x9e_37_79_b1)) >>> 0;
	h = Math.imul(h ^ (h >>> 16), 0x85_eb_ca_6b);
	h = Math.imul(h ^ (h >>> 13), 0xc2_b2_ae_35);
	h ^= h >>> 16;
	return (h >>> 0) / 4_294_967_296;
}

/** Idle eye wander: short holds between quick saccades, centred more often than not. */
function wander(seed: number, t: number): [number, number] {
	"worklet";
	const SLOT = 1.9;
	const s = Math.floor(t / SLOT);
	const target = (k: number): [number, number] => {
		if (noise(seed, 1000 + k * 3) < 0.4) {
			return [0, 0];
		}
		return [
			(noise(seed, 1001 + k * 3) * 2 - 1) * 0.6,
			(noise(seed, 1002 + k * 3) * 2 - 1) * 0.35,
		];
	};
	const a = target(s - 1);
	const b = target(s);
	const x = clamp((t - s * SLOT) / 0.16, 0, 1);
	const e = x * x * (3 - 2 * x);
	return [a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e];
}

function blendAct(a: ActMotion, b: ActMotion, k: number): ActMotion {
	"worklet";
	const m = (x: number, y: number) => x + (y - x) * k;
	return {
		gaze: m(a.gaze, b.gaze),
		gazeY: m(a.gazeY, b.gazeY),
		lift: m(a.lift, b.lift),
		pitch: m(a.pitch, b.pitch),
		roll: m(a.roll, b.roll),
		sx: m(a.sx, b.sx),
		sy: m(a.sy, b.sy),
		yaw: m(a.yaw, b.yaw),
	};
}

export function volumePose(input: MotionInput): VolumePose {
	"worklet";
	const { pose: p, nod, hop, reduced, seed } = input;
	const live = reduced ? 0 : 1;
	const t = reduced ? 0 : input.clock + noise(seed, 7) * PHASE_S;
	const wave = (period: number, phase = 0) =>
		reduced ? 0 : Math.sin((TAU * t) / period + phase);
	const act = blendAct(
		actMotion(clamp(input.actFrom, 0, ACT_COUNT - 1), t, live),
		actMotion(clamp(input.act, 0, ACT_COUNT - 1), t, live),
		clamp(input.actT, 0, 1)
	);

	const looking = clamp(Math.abs(p.gazeX) + Math.abs(p.gazeY), 0, 1);
	const [wx, wy] = reduced ? [0, 0] : wander(seed, t);
	const gazeX = clamp(
		(p.gazeX + wx * WANDER * (1 - looking)) * act.gaze,
		-1,
		1
	);
	const gazeY = clamp(
		(p.gazeY + wy * WANDER * (1 - looking)) * act.gaze + act.gazeY,
		-1,
		1
	);
	const breath = wave(3.4, -Math.PI / 2);
	const fidget =
		Math.sin(input.clock * FIDGET_HZ) * p.restless * FIDGET_DEG * live;
	const arc = clamp(
		Math.max(p.eyeShape, (p.cheeks - ARC_FROM) / ARC_SPAN),
		0,
		1
	);

	return {
		arc: arc * arc * (3 - 2 * arc),
		gazeX,
		gazeY,
		lift:
			-0.45 * (1 - Math.cos((TAU * t) / 3.4)) * live +
			nod * NOD_DROP -
			hop * HOP_RISE +
			act.lift,
		open: clamp(p.eyeOpen, 0, MAX_OPEN),
		pitch:
			BASE_PITCH +
			0.04 * wave(4.7, 1) -
			gazeY * LOOK_PITCH -
			p.lean * LEAN_PITCH -
			nod * NOD_PITCH +
			act.pitch,
		roll: 1.6 * wave(5.3, 2) + p.tilt * TILT_DEG + fidget + act.roll,
		sx: (1 - 0.008 * breath + p.squash * SQUASH) * act.sx,
		sy: (1 + 0.012 * breath - p.squash * SQUASH + hop * HOP_STRETCH) * act.sy,
		yaw: BASE_YAW + 0.07 * wave(6.1) + gazeX * LOOK_YAW + act.yaw,
	};
}
