// What the body does in each of Talk's states, on top of its resting motion. No marks float
// around it: a state is motion and where the eyes go. Worklets, run every frame.

/** Talk's states for the body. `rest` is everything outside a talk. */
export const ACTS = [
	"rest",
	"listening",
	"speaking",
	"thinking",
	"blocked",
] as const;
export type Act = (typeof ACTS)[number];
export const ACT_COUNT = ACTS.length;
export const actIndex = (act: Act) => ACTS.indexOf(act);

/** Offsets to the resting pose; `sx`, `sy` and `gaze` multiply. */
export interface ActMotion {
	/** How much of the face pose's gaze is kept, and how far down the eyes go besides. */
	gaze: number;
	gazeY: number;
	lift: number;
	pitch: number;
	roll: number;
	sx: number;
	sy: number;
	yaw: number;
}

const TAU = Math.PI * 2;
const NOD_EVERY_S = 2.8;
const NOD_SHARPNESS = 6;

/** How much the mouth is open while speaking: syllables inside phrases, with pauses. */
function speakingBeat(t: number): number {
	"worklet";
	const syllable = Math.abs(Math.sin(t * 7.3));
	const phrase = Math.max(0, Math.sin(t * 1.15) * 0.8 + 0.45);
	return Math.min(1, syllable * phrase);
}

const still = (): ActMotion => {
	"worklet";
	return {
		gaze: 1,
		gazeY: 0,
		lift: 0,
		pitch: 0,
		roll: 0,
		sx: 1,
		sy: 1,
		yaw: 0,
	};
};

/** The motion of act `index` at time `t` (seconds); `live` is 0 under reduced motion. */
export function actMotion(index: number, t: number, live: number): ActMotion {
	"worklet";
	const wave = (period: number) => live * Math.sin((TAU * t) / period);
	const m = still();
	if (index === 1) {
		// Listening: leans in, head tilted, eyes on you, a small nod now and then.
		const nod =
			live * Math.max(0, Math.sin((TAU * t) / NOD_EVERY_S)) ** NOD_SHARPNESS;
		m.pitch = -0.05 - 0.09 * nod;
		m.roll = 6 + 1.2 * wave(4.4);
		m.gaze = 0.25;
		m.gazeY = 0.1 + 0.25 * nod;
	} else if (index === 2) {
		// Speaking: a small bob on each syllable, eyes mostly on you.
		const beat = live * speakingBeat(t);
		m.lift = -0.7 * beat;
		m.sy = 1 + 0.02 * beat;
		m.sx = 1 - 0.012 * beat;
		m.yaw = 0.05 * wave(2.9);
		m.gaze = 0.3;
	}
	return m;
}
