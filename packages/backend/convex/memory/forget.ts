import { WorkflowManager } from "@convex-dev/workflow";
import { v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import { ownToolsBack, ownToolsGone } from "../kits/ownTools";
import { rag } from "../rag";
import { deleteCheckIns } from "./checkIns";
import { doNotRecordOf } from "./doNotRecord";
import {
	entryText,
	forgottenEntry,
	mentionsForgotten,
	shortQuote,
} from "./forgetPolicy";
import { isCrisisSession, keepsPersonalMemory } from "./gate";
import { itemKey } from "./items";
import { memoryPool } from "./pools";
import {
	cutSemanticProfile,
	dropLinesCiting,
	queueProfileBuild,
} from "./profileStore";

export const UNDO_WINDOW_MS = 7 * 24 * 3_600_000;

const workflow = new WorkflowManager(components.workflow);

export const forgetWorkflow = workflow
	.define({
		args: {
			forgetId: v.id("memory_forgets"),
			sessionIds: v.array(v.id("sessions")),
			undoMs: v.number(),
		},
	})
	.handler(async (step, args): Promise<void> => {
		await step.runAction(
			internal.memory.purge.retryEpisodes,
			{ failedTries: 0, sessionIds: args.sessionIds },
			{ name: "hide words" }
		);
		await step.sleep(args.undoMs, { name: "undo window" });
		const rebuild = await step.runMutation(
			internal.memory.forget.purgeForgotten,
			{ forgetId: args.forgetId },
			{ name: "purge" }
		);
		if (rebuild.length > 0) {
			await step.runAction(
				internal.memory.purge.retryEpisodes,
				{ failedTries: 0, sessionIds: rebuild },
				{ name: "rebuild episodes" }
			);
		}
	});

async function chainOf(
	ctx: MutationCtx,
	item: Doc<"memory_items">
): Promise<Doc<"memory_items">[]> {
	const chainId = item.chainId ?? item._id;
	const root = await ctx.db.get("memory_items", chainId);
	const versions = root ? [root] : [];
	for await (const later of ctx.db
		.query("memory_items")
		.withIndex("by_chainId", (q) => q.eq("chainId", chainId))) {
		versions.push(later);
	}
	return versions.filter(
		(i) => i.emotionalProfileId === item.emotionalProfileId
	);
}

export async function forgetItems(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	items: Doc<"memory_items">[],
	text: string
): Promise<{ forgetId: Id<"memory_forgets">; purgeAt: number }> {
	const now = Date.now();
	const purgeAt = now + UNDO_WINDOW_MS;
	const chains = await Promise.all(items.map((i) => chainOf(ctx, i)));
	const versions = chains.flat();
	const sessionIds = [
		...new Set(versions.flatMap((i) => (i.sessionId ? [i.sessionId] : []))),
	];
	const forgetId = await ctx.db.insert("memory_forgets", {
		createdAt: now,
		emotionalProfileId: profileId,
		itemIds: versions.map((i) => i._id),
		purgeAt,
		sessionIds,
		text,
	});
	for (const version of versions) {
		await ctx.db.patch("memory_items", version._id, { forgetId });
	}
	await ownToolsGone(ctx, profileId, versions);
	const wordsPrivate = new Set<Id<"sessions">>();
	for (const sessionId of sessionIds) {
		const session = await ctx.db.get("sessions", sessionId);
		if (session && isCrisisSession(session)) {
			wordsPrivate.add(sessionId);
		}
	}
	for (const [n, item] of items.entries()) {
		const quoted = [...(chains[n] ?? [])]
			.sort((a, b) => b.version - a.version)
			.find((i) => i.quote && !(i.sessionId && wordsPrivate.has(i.sessionId)));
		const quote = quoted?.quote;
		const short = shortQuote(quote, item.text);
		await ctx.db.insert("memory_do_not_record", {
			createdAt: now,
			emotionalProfileId: profileId,
			forgetId,
			itemText: item.text,
			text: entryText(quote, item.text),
			...(short ? { quote: short } : {}),
			...(short && quoted?.sessionId ? { sessionId: quoted.sessionId } : {}),
		});
	}
	const workflowId = await workflow.start(
		ctx,
		internal.memory.forget.forgetWorkflow,
		{ forgetId, sessionIds, undoMs: UNDO_WINDOW_MS }
	);
	await ctx.db.patch("memory_forgets", forgetId, { workflowId });
	await scanForMentions(ctx, { forgetId, profileId });
	await queueProfileBuild(ctx, profileId);
	return { forgetId, purgeAt };
}

export async function undoForget(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	forgetId: Id<"memory_forgets">
): Promise<boolean> {
	const forget = await ctx.db.get("memory_forgets", forgetId);
	if (
		!forget ||
		forget.emotionalProfileId !== profileId ||
		forget.purgeAt <= Date.now()
	) {
		return false;
	}
	if (forget.workflowId) {
		try {
			await workflow.cancel(ctx, forget.workflowId);
		} catch {
			// Already finished or cancelled: the purge checks the row first.
		}
	}
	const back: Doc<"memory_items">[] = [];
	for (const id of forget.itemIds) {
		const item = await ctx.db.get("memory_items", id);
		if (item?.forgetId === forgetId) {
			await ctx.db.patch("memory_items", id, { forgetId: undefined });
			back.push(item);
		}
	}
	await ownToolsBack(ctx, profileId, back);
	for (const entry of await entriesOf(ctx, forget)) {
		await ctx.db.delete("memory_do_not_record", entry._id);
	}
	await ctx.db.delete("memory_forgets", forgetId);
	await queueProfileBuild(ctx, profileId);
	if (forget.sessionIds.length > 0) {
		await ctx.scheduler.runAfter(0, internal.memory.purge.retryEpisodes, {
			failedTries: 0,
			sessionIds: forget.sessionIds,
		});
	}
	return true;
}

export async function recordTopic(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	topic: string,
	forgetId?: Id<"memory_forgets">
): Promise<void> {
	const lowered = topic.toLowerCase();
	const entries = await doNotRecordOf(ctx, profileId);
	const kept = entries.some(
		(e) => e.forgetId === undefined && e.text.toLowerCase() === lowered
	);
	if (!kept) {
		const entryId = await ctx.db.insert("memory_do_not_record", {
			createdAt: Date.now(),
			emotionalProfileId: profileId,
			forgetId,
			text: topic,
		});
		if (!forgetId) {
			await scanForMentions(ctx, { entryId, profileId });
		}
	}
}

const MENTION_PAGE = 50;

const FORGET_ENTRIES = 200;

const scanArgs = {
	cursor: v.union(v.string(), v.null()),
	entryId: v.optional(v.id("memory_do_not_record")),
	forgetId: v.optional(v.id("memory_forgets")),
	profileId: v.id("emotional_profiles"),
};

async function scanForMentions(
	ctx: MutationCtx,
	args: {
		profileId: Id<"emotional_profiles">;
		forgetId?: Id<"memory_forgets">;
		entryId?: Id<"memory_do_not_record">;
	}
): Promise<void> {
	await memoryPool.enqueueAction(ctx, internal.memory.forget.scanMentions, {
		...args,
		cursor: null,
	});
}

export const mentionPage = internalQuery({
	args: scanArgs,
	handler: async (ctx, { cursor, entryId, forgetId, profileId }) => {
		const done = { continueCursor: "", isDone: true, read: 0, sessionIds: [] };
		let entries: Doc<"memory_do_not_record">[] = [];
		if (forgetId) {
			if (await ctx.db.get("memory_forgets", forgetId)) {
				entries = await ctx.db
					.query("memory_do_not_record")
					.withIndex("by_forgetId", (q) => q.eq("forgetId", forgetId))
					.take(FORGET_ENTRIES);
			}
		} else if (entryId) {
			const entry = await ctx.db.get("memory_do_not_record", entryId);
			entries = entry ? [entry] : [];
		}
		const looking = entries
			.filter((e) => e.emotionalProfileId === profileId)
			.map(forgottenEntry);
		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
			.unique();
		if (looking.length === 0 || !keepsPersonalMemory(preferences)) {
			return done;
		}
		const since = preferences?.personalMemoryResumedAt ?? 0;
		const page = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.paginate({ cursor, numItems: MENTION_PAGE });
		const sessionIds = page.page
			.filter(
				(s) =>
					s.kept !== false &&
					!isCrisisSession(s) &&
					s.createdAt >= since &&
					[s.rawInput, s.mirrorText, s.distilledText].some(
						(text) =>
							text !== undefined && mentionsForgotten(text, looking, s._id)
					)
			)
			.map((s) => s._id);
		return {
			continueCursor: page.continueCursor,
			isDone: page.isDone,
			read: page.page.length,
			sessionIds,
		};
	},
	returns: v.object({
		continueCursor: v.string(),
		isDone: v.boolean(),
		read: v.number(),
		sessionIds: v.array(v.id("sessions")),
	}),
});

export const addMentions = internalMutation({
	args: {
		forgetId: v.optional(v.id("memory_forgets")),
		sessionIds: v.array(v.id("sessions")),
	},
	handler: async (ctx, { forgetId, sessionIds }) => {
		if (!forgetId) {
			return { live: true, rebuild: sessionIds };
		}
		const forget = await ctx.db.get("memory_forgets", forgetId);
		if (!forget) {
			return { live: false, rebuild: [] };
		}
		const held = new Set<string>(forget.sessionIds);
		const rebuild = sessionIds.filter((id) => !held.has(id));
		if (rebuild.length > 0) {
			await ctx.db.patch("memory_forgets", forgetId, {
				sessionIds: [...forget.sessionIds, ...rebuild],
			});
		}
		return { live: true, rebuild };
	},
	returns: v.object({
		live: v.boolean(),
		rebuild: v.array(v.id("sessions")),
	}),
});

export const scanMentions = internalAction({
	args: scanArgs,
	handler: async (ctx, args) => {
		const page = await ctx.runQuery(internal.memory.forget.mentionPage, args);
		let live = true;
		if (page.sessionIds.length > 0) {
			const added = await ctx.runMutation(internal.memory.forget.addMentions, {
				forgetId: args.forgetId,
				sessionIds: page.sessionIds,
			});
			({ live } = added);
			if (added.rebuild.length > 0) {
				await memoryPool.enqueueAction(
					ctx,
					internal.memory.purge.retryEpisodes,
					{ failedTries: 0, sessionIds: added.rebuild }
				);
			}
		}
		if (live && !page.isDone) {
			await memoryPool.enqueueAction(ctx, internal.memory.forget.scanMentions, {
				...args,
				cursor: page.continueCursor,
			});
		}
		return null;
	},
	returns: v.null(),
});

const entriesOf = (ctx: MutationCtx, forget: Doc<"memory_forgets">) =>
	ctx.db
		.query("memory_do_not_record")
		.withIndex("by_forgetId", (q) => q.eq("forgetId", forget._id))
		.collect();

export const purgeForgotten = internalMutation({
	args: { forgetId: v.id("memory_forgets") },
	handler: async (ctx, { forgetId }) => {
		const forget = await ctx.db.get("memory_forgets", forgetId);
		if (!forget) {
			return [];
		}
		const namespace = await rag.getNamespace(ctx, {
			namespace: forget.emotionalProfileId,
		});
		const deleted: Id<"memory_items">[] = [];
		for (const id of forget.itemIds) {
			const item = await ctx.db.get("memory_items", id);
			if (item?.forgetId !== forgetId) {
				continue;
			}
			if (namespace) {
				await rag.deleteByKeyAsync(ctx, {
					key: itemKey(id),
					namespaceId: namespace.namespaceId,
				});
			}
			const credited = await ctx.db
				.query("memory_outcome_events")
				.withIndex("by_itemId", (q) => q.eq("itemId", id))
				.collect();
			for (const event of credited) {
				await ctx.db.delete("memory_outcome_events", event._id);
			}
			await ctx.db.delete("memory_items", id);
			deleted.push(id);
		}
		await dropLinesCiting(ctx, forget.emotionalProfileId, deleted);
		await deleteCheckIns(ctx, deleted);
		await cutSemanticProfile(ctx, forget.emotionalProfileId);
		for (const entry of await entriesOf(ctx, forget)) {
			await ctx.db.patch("memory_do_not_record", entry._id, {
				forgetId: undefined,
			});
		}
		await ctx.db.delete("memory_forgets", forgetId);
		const rebuild: Id<"sessions">[] = [];
		for (const sessionId of forget.sessionIds) {
			if (await ctx.db.get("sessions", sessionId)) {
				rebuild.push(sessionId);
			}
		}
		return rebuild;
	},
	returns: v.array(v.id("sessions")),
});
