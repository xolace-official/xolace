import { defineTable } from "convex/server";
import { v } from "convex/values";
import {
	quoteBackgroundFileValidator,
	quoteBackgroundInkValidator,
	quoteBackgroundKindValidator,
} from "../lib/validators";

export const quoteBackgroundsTables = {
	quote_backgrounds: defineTable({
		active: v.boolean(),
		audio: v.optional(quoteBackgroundFileValidator),
		ink: quoteBackgroundInkValidator,
		key: v.string(),
		kind: quoteBackgroundKindValidator,
		name: v.string(),
		order: v.number(),
		plus: v.boolean(),
		poster: v.optional(quoteBackgroundFileValidator),
		updatedAt: v.number(),
		video: v.optional(quoteBackgroundFileValidator),
	})
		.index("by_key", ["key"])
		.index("by_active_and_order", ["active", "order"]),
};
