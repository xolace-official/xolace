import { type Infer, v } from "convex/values";

export const memoryItemTypeValidator = v.union(
	v.literal("fact"),
	v.literal("preference"),
	v.literal("person"),
	v.literal("tool"),
	v.literal("upcoming_event"),
	v.literal("anticipated_moment")
);
export type MemoryItemType = Infer<typeof memoryItemTypeValidator>;

export const memoryItemOriginValidator = v.union(
	v.literal("stated"),
	v.literal("inferred")
);
export type MemoryItemOrigin = Infer<typeof memoryItemOriginValidator>;

export const memoryItemStatusValidator = v.union(
	v.literal("suggested"),
	v.literal("confirmed"),
	v.literal("declined")
);
export type MemoryItemStatus = Infer<typeof memoryItemStatusValidator>;

export const memoryItemSourceValidator = v.union(
	v.object({ kind: v.literal("session") }),
	v.object({
		installId: v.string(),
		/** The kit item it came from; stable across the kit's versions (#1217). */
		itemKey: v.optional(v.string()),
		kind: v.literal("kit"),
		kitId: v.string(),
		version: v.number(),
	}),
	v.object({ kind: v.literal("user") })
);
export type MemoryItemSource = Infer<typeof memoryItemSourceValidator>;

/**
 * What a tool opens in the app, by a key that is the same on every deployment
 * (an exercise title, a track or read slug, a specialty slug, a piece id).
 * A vent or a reflection opens a new one, so has no key. Kit tools carry it
 * (#1217); the user's own tools may later.
 */
export const toolOpensValidator = v.object({
	key: v.optional(v.string()),
	kind: v.union(
		v.literal("exercise"),
		v.literal("track"),
		v.literal("read"),
		v.literal("xolacer"),
		v.literal("piece"),
		v.literal("vent"),
		v.literal("reflection")
	),
});
export type ToolOpens = Infer<typeof toolOpensValidator>;

export const memoryItemToolValidator = v.object({
	howToTell: v.optional(v.string()),
	name: v.optional(v.string()),
	opens: v.optional(toolOpensValidator),
	steps: v.array(v.string()),
	whenToUse: v.string(),
});
export type MemoryItemTool = Infer<typeof memoryItemToolValidator>;

export const memoryItemEventValidator = v.object({
	date: v.string(),
	name: v.optional(v.string()),
	recurs: v.optional(v.literal("yearly")),
});
export type MemoryItemEvent = Infer<typeof memoryItemEventValidator>;

export const memoryItemDayPartValidator = v.union(
	v.literal("morning"),
	v.literal("afternoon"),
	v.literal("evening"),
	v.literal("night")
);
export type MemoryItemDayPart = Infer<typeof memoryItemDayPartValidator>;

export const memoryItemMomentValidator = v.object({
	every: v.union(v.literal("week"), v.literal("month"), v.literal("year")),
	on: v.number(),
	part: v.optional(memoryItemDayPartValidator),
});
export type MemoryItemMoment = Infer<typeof memoryItemMomentValidator>;
