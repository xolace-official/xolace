import { type Infer, v } from "convex/values";

export const profileSectionValidator = v.union(
	v.literal("people"),
	v.literal("weighs"),
	v.literal("helps"),
	v.literal("goals"),
	v.literal("coming_up"),
	v.literal("lately"),
	v.literal("talk")
);
export type ProfileSection = Infer<typeof profileSectionValidator>;

export const BUCKET_ENTRIES = 5;
export const LATELY_LINES = 3;
export const LATELY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
export const LATELY_MS = LATELY_DAYS * DAY_MS;
export const UNSEEN_MS = 182 * DAY_MS;

export function lineCurrent(
	section: ProfileSection,
	lastSeen: number[],
	now: number
): boolean {
	return (
		lastSeen.length > 0 &&
		lastSeen.every((at) => at >= now - UNSEEN_MS) &&
		(section !== "lately" || Math.max(...lastSeen) >= now - LATELY_MS)
	);
}

export const TALK_LINES = 4;

export const isBucket = (section: ProfileSection) =>
	section !== "lately" && section !== "talk";

export const PROFILE_SECTIONS: readonly ProfileSection[] = [
	"talk",
	"people",
	"coming_up",
	"weighs",
	"helps",
	"goals",
	"lately",
];

export const profileLineValidator = v.object({
	at: v.number(),
	itemIds: v.array(v.id("memory_items")),
	section: profileSectionValidator,
	summary: v.optional(v.boolean()),
	text: v.string(),
});
export type ProfileLine = Infer<typeof profileLineValidator>;
