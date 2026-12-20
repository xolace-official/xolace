import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx, internalAction } from "../../_generated/server";
import { rag } from "../../rag";
import { embedSessionText } from "../helpers/embedSessionText";
import { bestScoreByKey, syncKey } from "../helpers/namespaceIndex";

export const XOLACER_NAMESPACE = "xolacer";

async function syncEntry(
	ctx: ActionCtx,
	emotionalProfileId: Id<"emotional_profiles">
) {
	const text = await ctx.runQuery(internal.xolacers.embed.textForIndex, {
		emotionalProfileId,
	});
	await syncKey(ctx, XOLACER_NAMESPACE, emotionalProfileId, text);
}

export const indexXolacer = internalAction({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		await syncEntry(ctx, emotionalProfileId);
		return null;
	},
	returns: v.null(),
});

export const indexAll = internalAction({
	args: {},
	handler: async (ctx) => {
		const ids = await ctx.runQuery(
			internal.xolacers.embed.profileIdsForIndex,
			{}
		);
		for (const id of ids) {
			await syncEntry(ctx, id);
		}
		return null;
	},
	returns: v.null(),
});

export const sweepIndex = internalAction({
	args: {},
	handler: async (ctx) => {
		const found = await rag.getNamespace(ctx, { namespace: XOLACER_NAMESPACE });
		if (!found) {
			return null;
		}
		const { page } = await rag.list(ctx, {
			limit: 1000,
			namespaceId: found.namespaceId,
		});
		for (const { key } of page) {
			if (!key) {
				continue;
			}
			const id = key as Id<"emotional_profiles">;
			const text = await ctx.runQuery(internal.xolacers.embed.textForIndex, {
				emotionalProfileId: id,
			});
			if (text === null) {
				await syncKey(ctx, XOLACER_NAMESPACE, id, null);
			}
		}
		return null;
	},
	returns: v.null(),
});

const SEARCH_LIMIT = 100;

export async function searchXolacers(
	ctx: ActionCtx,
	text: string
): Promise<Partial<Record<Id<"emotional_profiles">, number>> | undefined> {
	const vector = await embedSessionText(text);
	if (vector === null) {
		return undefined;
	}
	try {
		return Object.fromEntries(
			await bestScoreByKey(ctx, XOLACER_NAMESPACE, vector, SEARCH_LIMIT)
		);
	} catch (error) {
		console.error("searchXolacers failed", error);
		return undefined;
	}
}
