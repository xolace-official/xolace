import { type Infer, v } from "convex/values";

// The shape of a memory item (#1078, ADR 0013), shared by the schema and the
// memory module. Widen these additively: rows already stored must still
// validate (store-gap).

/**
 * What a memory item is about. A tool (#1079) is something that helps them,
 * with its `tool` details; an upcoming event (#1084) something dated they
 * said is coming, with its `event`; an anticipated moment (#1087) a time
 * that keeps coming back as hard for them, with its `moment`. Always
 * Xolace's guess, and a moment only from its third sighting.
 */
export const memoryItemTypeValidator = v.union(
	v.literal("fact"),
	v.literal("preference"),
	v.literal("person"),
	v.literal("tool"),
	v.literal("upcoming_event"),
	v.literal("anticipated_moment")
);
export type MemoryItemType = Infer<typeof memoryItemTypeValidator>;

/** Whether the user said it (stated) or Xolace inferred it. */
export const memoryItemOriginValidator = v.union(
	v.literal("stated"),
	v.literal("inferred")
);
export type MemoryItemOrigin = Infer<typeof memoryItemOriginValidator>;

/** Where the user stands on it: not yet asked, confirmed, or declined. */
export const memoryItemStatusValidator = v.union(
	v.literal("suggested"),
	v.literal("confirmed"),
	v.literal("declined")
);
export type MemoryItemStatus = Infer<typeof memoryItemStatusValidator>;

/**
 * Where an item came from (#1079, ADR 0013):
 * - a session (a vent or a Talk), its id in the item's `sessionId`;
 * - a kit the user installed: the install, the kit and its version. Nothing
 *   writes this yet; support kits will, as confirmed tools;
 * - the user directly: a correction, "remember that…", a tool they add.
 * Every deletion path handles each one: the session cascade takes what rests
 * on a session, and memory off, the data wipe and account deletion take
 * them all.
 */
export const memoryItemSourceValidator = v.union(
	v.object({ kind: v.literal("session") }),
	v.object({
		installId: v.string(),
		kind: v.literal("kit"),
		kitId: v.string(),
		version: v.number(),
	}),
	v.object({ kind: v.literal("user") })
);
export type MemoryItemSource = Infer<typeof memoryItemSourceValidator>;

/**
 * What a tool item holds beside its sentence (#1079): when to use it (what
 * recall searches by, with the sentence), the steps, and how to tell it
 * worked.
 */
export const memoryItemToolValidator = v.object({
	howToTell: v.optional(v.string()),
	/**
	 * What it is in a few words, said to them ("your walk round the block"),
	 * for the check-in's tool sheet (#1108); items kept before it have none.
	 * Since #1108 `whenToUse` and `howToTell` are said to them too.
	 */
	name: v.optional(v.string()),
	steps: v.array(v.string()),
	whenToUse: v.string(),
});
export type MemoryItemTool = Infer<typeof memoryItemToolValidator>;

/**
 * When an upcoming event is (#1084): its day, "YYYY-MM-DD", on their
 * calendar, worked out from the day they told it; and `yearly` when they said
 * it comes round every year (an anniversary), so it recurs and never expires.
 * `name`: what it is in a few words, said to them ("your job interview"),
 * for its event check-ins; items kept before it have none.
 */
export const memoryItemEventValidator = v.object({
	date: v.string(),
	name: v.optional(v.string()),
	recurs: v.optional(v.literal("yearly")),
});
export type MemoryItemEvent = Infer<typeof memoryItemEventValidator>;

/** The part of the day an anticipated moment weighs in. */
export const memoryItemDayPartValidator = v.union(
	v.literal("morning"),
	v.literal("afternoon"),
	v.literal("evening"),
	v.literal("night")
);
export type MemoryItemDayPart = Infer<typeof memoryItemDayPartValidator>;

/**
 * When an anticipated moment comes round (#1087): every week on a weekday
 * (`on` 0 for Sunday to 6), every month on a day of it (`on` 1 to 31, the
 * last day in a shorter month), or every year in a month (`on` 1 to 12, a
 * season such as exams). Never a date: a date that hurts (a death, a
 * breakup) is only ever an upcoming event they stated.
 */
export const memoryItemMomentValidator = v.object({
	every: v.union(v.literal("week"), v.literal("month"), v.literal("year")),
	on: v.number(),
	part: v.optional(memoryItemDayPartValidator),
});
export type MemoryItemMoment = Infer<typeof memoryItemMomentValidator>;
