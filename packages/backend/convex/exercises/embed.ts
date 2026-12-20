import { v } from "convex/values";
import { internalQuery } from "../_generated/server";

export const textsForIndex = internalQuery({
	args: {},
	handler: async (ctx) => {
		const exercises = await ctx.db.query("exercises").take(100);
		return exercises.map((e) => ({
			text: e.active
				? [
						e.title.replaceAll("_", " "),
						...e.steps.map((s) => s.defaultContent ?? s.content),
					].join("\n")
				: null,
			title: e.title,
		}));
	},
	returns: v.array(
		v.object({ text: v.union(v.string(), v.null()), title: v.string() })
	),
});
