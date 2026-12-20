import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { type ActionCtx, internalAction } from "../../_generated/server";
import type { ExerciseSimilarity } from "../../exercises/match";
import { bestScoreByKey, syncKey } from "../helpers/namespaceIndex";

export const EXERCISE_NAMESPACE = "exercises";

export const indexExercises = internalAction({
	args: {},
	handler: async (ctx) => {
		const texts = await ctx.runQuery(
			internal.exercises.embed.textsForIndex,
			{}
		);
		for (const { title, text } of texts) {
			await syncKey(ctx, EXERCISE_NAMESPACE, title, text);
		}
		return null;
	},
	returns: v.null(),
});

const SEARCH_LIMIT = 30;

export async function searchExercises(
	ctx: ActionCtx,
	vector: number[] | null
): Promise<ExerciseSimilarity | undefined> {
	if (vector === null) {
		return undefined;
	}
	try {
		return Object.fromEntries(
			await bestScoreByKey(ctx, EXERCISE_NAMESPACE, vector, SEARCH_LIMIT)
		);
	} catch (error) {
		console.error("searchExercises failed", error);
		return undefined;
	}
}
