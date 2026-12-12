import { type Infer, v } from "convex/values";

// The shape of the memory profile built from memory items (#1083), shared by
// the schema, the writer (`memory/profile.ts`) and the gate. Widen these
// additively: rows already stored must still validate (store-gap).

/**
 * Where a line sits in the memory profile:
 * - the buckets: `people`, `weighs` (what weighs on them), `helps` (what
 *   helps), `goals`, `coming_up`;
 * - `lately`: what has been going on, short and dated (it replaces the
 *   semantic profile's trajectory);
 * - `talk`: how to talk to them, beside the calibration the tone loop
 *   writes.
 */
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

/** Entries a bucket keeps; past that its older ones fold into a summary entry. */
export const BUCKET_ENTRIES = 5;
/** Lines `lately` keeps, from the last `LATELY_DAYS`. */
export const LATELY_LINES = 3;
export const LATELY_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
/** How far back `lately` reaches. */
export const LATELY_MS = LATELY_DAYS * DAY_MS;
/**
 * Items leave the memory profile when unseen this long (spec #1073,
 * lifespans); they stay searchable.
 */
export const UNSEEN_MS = 182 * DAY_MS;

/**
 * Whether a line may still show at `now`, from when its items were last
 * seen: every one within `UNSEEN_MS`, and for `lately` the newest within
 * `LATELY_MS`. The build and the gate both apply it, so an unchanged profile
 * still ages.
 */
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

/** How-to-talk lines kept beside the calibration. */
export const TALK_LINES = 4;

/** The buckets: every section but `lately` and `talk`. */
export const isBucket = (section: ProfileSection) =>
	section !== "lately" && section !== "talk";

/** Every section, in the order a reader sees them. */
export const PROFILE_SECTIONS: readonly ProfileSection[] = [
	"talk",
	"people",
	"coming_up",
	"weighs",
	"helps",
	"goals",
	"lately",
];

/**
 * One line of the memory profile. It cites the memory items it rests on, and
 * a reader sees it only while every one of them is still in reach of the
 * gate: forgetting, purging or replacing its evidence removes the line.
 */
export const profileLineValidator = v.object({
	/** The newest time its evidence was seen: how a `lately` line is dated. */
	at: v.number(),
	/** The memory items it rests on, at least one. */
	itemIds: v.array(v.id("memory_items")),
	section: profileSectionValidator,
	/** Older entries of its section folded into one. */
	summary: v.optional(v.boolean()),
	text: v.string(),
});
export type ProfileLine = Infer<typeof profileLineValidator>;
