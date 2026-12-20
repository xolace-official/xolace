import { defineTable } from "convex/server";
import { v } from "convex/values";

export const quotesTables = {
	quote_themes: defineTable({
		quoteId: v.id("quotes"),
		theme: v.string(),
	})
		.index("by_theme", ["theme"])
		.index("by_quoteId", ["quoteId"]),

	quotes: defineTable({
		language: v.optional(v.string()),
		source: v.optional(v.string()),
		text: v.string(),
		themes: v.array(v.string()),
		title: v.optional(v.string()),
	})
		.index("by_theme_0", ["themes"])
		.searchIndex("search_text", { searchField: "text" }),
};
