import { type Infer, v } from "convex/values";

// The shape of a memory item (#1078, ADR 0013), shared by the schema and the
// memory module. Widen these additively: rows already stored must still
// validate (store-gap).

/** What a memory item is about. Extraction writes fact, preference and person. */
export const memoryItemTypeValidator = v.union(
	v.literal("fact"),
	v.literal("preference"),
	v.literal("person"),
	// Later tickets: upcoming events (#1084), tools (#1079), anticipated
	// moments (#1087).
	v.literal("upcoming_event"),
	v.literal("tool"),
	v.literal("anticipated_moment")
);
export type MemoryItemType = Infer<typeof memoryItemTypeValidator>;

/** Whether the user said it (stated) or Xolace inferred it. */
export const memoryItemOriginValidator = v.union(
	v.literal("stated"),
	v.literal("inferred")
);

/** Where the user stands on it: not yet asked, confirmed, or declined. */
export const memoryItemStatusValidator = v.union(
	v.literal("suggested"),
	v.literal("confirmed"),
	v.literal("declined")
);

/**
 * Where an item came from. A session (a vent or a Talk) for now, its id in
 * the item's `sessionId`; #1079 widens this to a union with a kit and the
 * user directly.
 */
export const memoryItemSourceValidator = v.object({
	kind: v.literal("session"),
});
