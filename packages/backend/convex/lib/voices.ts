import { type Infer, v } from "convex/values";

// biome-ignore lint/performance/noBarrelFile: TALK_FALLBACK_VOICE and VoiceSlug moved to lib/shared and stay importable here under their old names (packages/backend/AGENTS.md, Public surface).
export { TALK_FALLBACK_VOICE, type VoiceSlug } from "./shared";

export const voiceSlugValidator = v.union(
	v.literal("sage"),
	v.literal("wren"),
	v.literal("vesper"),
	v.literal("ash")
);

export const talkPaceValidator = v.union(
	v.literal("slower"),
	v.literal("normal")
);
export type TalkPace = Infer<typeof talkPaceValidator>;
export const TALK_SPEED: Record<TalkPace, number> = {
	normal: 1.0,
	slower: 0.85,
};

export const talkDirectnessValidator = v.union(
	v.literal("gentle"),
	v.literal("straight")
);
export type TalkDirectness = Infer<typeof talkDirectnessValidator>;

export const talkLookValidator = v.union(
	v.literal("xolace"),
	v.literal("tide"),
	v.literal("moss"),
	v.literal("dusk"),
	v.literal("ember"),
	v.literal("theme"),
	v.literal("chalk")
);
export type TalkLook = Infer<typeof talkLookValidator>;

export const talkViewValidator = v.union(
	v.literal("conversation"),
	v.literal("companion")
);
export type TalkView = Infer<typeof talkViewValidator>;
