import { TableAggregate } from "@convex-dev/aggregate";
import { components } from "../_generated/api";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

export const reflectionRank = new TableAggregate<{
	Key: number;
	DataModel: DataModel;
	TableName: "emotional_profiles";
}>(components.reflectionRank, {
	sortKey: (doc) => doc.sessionCount,
});

export async function rankInsert(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
) {
	const doc = await ctx.db.get("emotional_profiles", profileId);
	if (doc) {
		await reflectionRank.insertIfDoesNotExist(ctx, doc);
	}
}

export async function rankReplace(
	ctx: MutationCtx,
	oldDoc: Doc<"emotional_profiles">
) {
	const newDoc = await ctx.db.get("emotional_profiles", oldDoc._id);
	if (newDoc) {
		await reflectionRank.replaceOrInsert(ctx, oldDoc, newDoc);
	}
}

export async function rankDelete(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
) {
	const doc = await ctx.db.get("emotional_profiles", profileId);
	if (doc) {
		await reflectionRank.deleteIfExists(ctx, doc);
	}
}
