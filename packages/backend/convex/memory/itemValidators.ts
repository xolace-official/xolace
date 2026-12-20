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
		kind: v.literal("kit"),
		kitId: v.string(),
		version: v.number(),
	}),
	v.object({ kind: v.literal("user") })
);
export type MemoryItemSource = Infer<typeof memoryItemSourceValidator>;

export const memoryItemToolValidator = v.object({
	howToTell: v.optional(v.string()),
	name: v.optional(v.string()),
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
