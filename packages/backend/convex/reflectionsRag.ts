import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
} from "./_generated/server";
import { notContributedBy } from "./lib/reflectionAuthor";
import { SIMILAR_INTENSITY } from "./lib/reflectionMatching";
import { isUnread } from "./lib/understandingVocab";
import { NO_GRANULAR_LABEL, REFLECTION_POOL_NAMESPACE, rag } from "./rag";

export const getReflectionForRag = internalQuery({
	args: { reflectionId: v.id("reflections") },
	handler: async (ctx, args) => {
		const r = await ctx.db.get("reflections", args.reflectionId);
		if (!r) {
			return null;
		}
		return {
			displayText: r.displayText,
			granularLabel: r.granularLabel ?? null,
			primaryEmotion: r.primaryEmotion,
			status: r.status,
		};
	},
});

export const ingestReflection = internalAction({
	args: { reflectionId: v.id("reflections") },
	handler: async (ctx, args) => {
		const r = await ctx.runQuery(internal.reflectionsRag.getReflectionForRag, {
			reflectionId: args.reflectionId,
		});
		if (r?.status !== "active") {
			const namespace = await rag.getNamespace(ctx, {
				namespace: REFLECTION_POOL_NAMESPACE,
			});
			if (namespace) {
				await rag.deleteByKey(ctx, {
					key: args.reflectionId,
					namespaceId: namespace.namespaceId,
				});
			}
			return;
		}

		await rag.add(ctx, {
			filterValues: [
				{ name: "primaryEmotion", value: r.primaryEmotion },
				{ name: "granularLabel", value: r.granularLabel ?? NO_GRANULAR_LABEL },
				{ name: "status", value: r.status },
			],
			key: args.reflectionId,
			namespace: REFLECTION_POOL_NAMESPACE,
			text: r.displayText,
		});
	},
});

export const listActiveForBackfill = internalQuery({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, args) => {
		const page = await ctx.db
			.query("reflections")
			.withIndex("by_status", (q) => q.eq("status", "active"))
			.paginate(args.paginationOpts);
		return {
			continueCursor: page.continueCursor,
			ids: page.page.map((r) => r._id),
			isDone: page.isDone,
		};
	},
});

export const backfillPool = internalAction({
	args: { cursor: v.optional(v.union(v.string(), v.null())) },
	handler: async (ctx, args) => {
		const page = await ctx.runQuery(
			internal.reflectionsRag.listActiveForBackfill,
			{ paginationOpts: { cursor: args.cursor ?? null, numItems: 25 } }
		);

		for (const reflectionId of page.ids) {
			await ctx.runAction(internal.reflectionsRag.ingestReflection, {
				reflectionId,
			});
		}

		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.reflectionsRag.backfillPool, {
				cursor: page.continueCursor,
			});
		}
	},
});

export const getSessionForSemantic = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return null;
		}

		const metadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();

		// Its mirror is the stock safe line, which says nothing about them to match on.
		if (metadata && isUnread(metadata)) {
			return { intensity: null, queryText: null };
		}

		const queryText = session.mirrorText ?? session.rawInput ?? null;
		return { intensity: metadata?.intensity ?? null, queryText };
	},
});

export const finalizeSemanticMatches = internalMutation({
	args: {
		candidateKeys: v.array(v.string()),
		intensity: v.union(v.number(), v.null()),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return;
		}
		const notOwn = await notContributedBy(session.emotionalProfileId);

		const matched: Id<"reflections">[] = [];
		for (const key of args.candidateKeys) {
			const id = ctx.db.normalizeId("reflections", key);
			if (!id) {
				continue;
			}
			const r = await ctx.db.get("reflections", id);
			if (r?.status !== "active" || !notOwn(r)) {
				continue;
			}
			if (
				args.intensity !== null &&
				Math.abs(r.intensity - args.intensity) > SIMILAR_INTENSITY
			) {
				continue;
			}
			matched.push(id);
			if (matched.length >= 4) {
				break;
			}
		}

		await ctx.db.patch("sessions", args.sessionId, {
			semanticMatchIds: matched,
		});
	},
});

export const computeSemanticMatches = internalAction({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const info = await ctx.runQuery(
			internal.reflectionsRag.getSessionForSemantic,
			{ sessionId: args.sessionId }
		);
		if (!info?.queryText) {
			return;
		}

		const { entries } = await rag.search(ctx, {
			filters: [{ name: "status", value: "active" }],
			limit: 8,
			namespace: REFLECTION_POOL_NAMESPACE,
			query: info.queryText,
		});

		const candidateKeys = entries
			.map((e) => e.key)
			.filter((k): k is string => !!k);
		if (candidateKeys.length === 0) {
			return;
		}

		await ctx.runMutation(internal.reflectionsRag.finalizeSemanticMatches, {
			candidateKeys,
			intensity: info.intensity,
			sessionId: args.sessionId,
		});
	},
});
