// PROTOTYPE (proto/flux-volume): Talk's own states on the volume engine, and the face kit's
// pose for every state, so the full face reads the same moment the body acts out.
import { lerpPose, NEUTRAL, type Pose, PRESETS } from "../pose";
import type { AvatarStateDefinition } from "./engine/motion.ts";
import type { AvatarMood, AvatarState } from "./engine/types.ts";

const TAU = Math.PI * 2;
const NOD_EVERY_S = 2.8;
const NOD_SHARPNESS = 6;

/** How much the mouth is open while speaking: syllables inside phrases, with pauses. */
export function speakingBeat(t: number): number {
	const syllable = Math.abs(Math.sin(t * 7.3));
	const phrase = Math.max(0, Math.sin(t * 1.15) * 0.8 + 0.45);
	return Math.min(1, syllable * phrase);
}

/** Listening: leans in, head tilted, eyes on you, a small nod now and then. */
export const LISTENING: AvatarStateDefinition = {
	id: "listening",
	pose(ctx) {
		const pose = ctx.rest(1.3);
		const nod = ctx.reducedMotion
			? 0
			: Math.max(0, Math.sin((TAU * ctx.t) / NOD_EVERY_S)) ** NOD_SHARPNESS;
		pose.pitch -= 0.05 + 0.09 * nod;
		pose.roll = 6 + 1.2 * ctx.wave(4.4);
		pose.gazeX *= 0.25;
		pose.gazeY = pose.gazeY * 0.25 + 0.1 + 0.25 * nod;
		return pose;
	},
};

/** Speaking: a small bob on each syllable, eyes mostly on you. */
export const SPEAKING: AvatarStateDefinition = {
	id: "speaking",
	pose(ctx) {
		const pose = ctx.rest(0.9);
		const beat = ctx.reducedMotion ? 0 : speakingBeat(ctx.t);
		pose.lift -= 0.7 * beat * ctx.live;
		pose.sy *= 1 + 0.02 * beat;
		pose.sx *= 1 - 0.012 * beat;
		pose.yaw += 0.05 * ctx.wave(2.9);
		pose.gazeX *= 0.3;
		pose.gazeY *= 0.3;
		return pose;
	},
};

export type ProtoState = AvatarState | "listening" | "speaking";

const TALK: Record<string, AvatarStateDefinition> = {
	listening: LISTENING,
	speaking: SPEAKING,
};

export const stateOf = (s: ProtoState): AvatarState | AvatarStateDefinition =>
	TALK[s] ?? (s as AvatarState);

const pose = (p: Partial<Pose>): Pose => ({ ...NEUTRAL, ...p });
const BLOCKED = pose({ brow: 0.7, browLift: 0.3, cheeks: 0, mouth: -0.45 });

/** The face kit's pose for a state and mood. */
export function facePoseFor(state: ProtoState, mood: AvatarMood): Pose {
	if (state === "done" || (mood === "happy" && state === "idle")) {
		return PRESETS.glad;
	}
	const base = {
		blocked: BLOCKED,
		done: PRESETS.glad,
		idle: NEUTRAL,
		listening: PRESETS.attentive,
		speaking: PRESETS.speaking,
		thinking: PRESETS.thinking,
		waiting: PRESETS.waiting,
		working: pose({ brow: 0.15, browLift: -0.2, mouth: 0.1 }),
	}[state];
	return mood === "happy" ? lerpPose(base, PRESETS.glad, 0.5) : base;
}
