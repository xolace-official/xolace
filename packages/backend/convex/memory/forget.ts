import { WorkflowManager } from "@convex-dev/workflow";
import { v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { rag } from "../rag";
import { DO_NOT_RECORD_LIMIT, itemKey } from "./items";
import { dropLinesCiting, queueProfileBuild } from "./profileStore";

// =============================================================
// FORGET (#1080, ADR 0012): hide at once, undo for seven days, then purge.
//
// - Forgetting an item marks every version of its chain `forgetId`; the
//   gate's `itemInReach` then keeps it from every reader at once (recall,
//   the screen, corrections, the memory profile).
// - It writes a do-not-record entry in their words (the item's quote when it
//   has one, with its sentence beside it), so extraction never learns it
//   again and every rebuild of an episode leaves those words out.
// - A durable workflow rebuilds its source episodes at once, waits out the
//   undo window, purges the chain (rows, lane entries, outcome events) and
//   rebuilds the episodes again. Only the do-not-record entry stays.
// - Undo inside the window cancels the workflow, shows the item again, takes
//   the entry back and rebuilds the episodes with their words.
//
// A topic (#1081) is one `forgetItems` call with the items its preview
// showed, plus `recordTopic`: one undo takes all of it back.
// =============================================================

/** How long a forget can be undone. */
export const UNDO_WINDOW_MS = 7 * 24 * 3_600_000;

const workflow = new WorkflowManager(components.workflow);

/** Versions of one chain looked through; a chain grows one per correction. */
const CHAIN_VERSIONS = 100;

/**
 * The forget's life after it is written: hide the words in its episodes now,
 * wait out the undo window, purge, then rebuild the episodes once more.
 * The window is an arg, never a constant here, so tuning it never reshapes
 * a running workflow's journal.
 */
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

/** Every version of an item's chain, this user's only. */
async function chainOf(
	ctx: MutationCtx,
	item: Doc<"memory_items">
): Promise<Doc<"memory_items">[]> {
	const chainId = item.chainId ?? item._id;
	const root = await ctx.db.get("memory_items", chainId);
	const later = await ctx.db
		.query("memory_items")
		.withIndex("by_chainId", (q) => q.eq("chainId", chainId))
		.take(CHAIN_VERSIONS);
	return [...(root ? [root] : []), ...later].filter(
		(i) => i.emotionalProfileId === item.emotionalProfileId
	);
}

/**
 * Forget these items (each the newest version a reader saw, `reachableItem`)
 * as one forget the user can undo: hidden from every reader at once, a
 * do-not-record entry each, and the workflow that purges them started.
 * `text` is what the screen shows for it while it can be undone.
 */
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
	for (const [n, item] of items.entries()) {
		// Their own words where it rests on some: the newest version's quote.
		const quote = [...(chains[n] ?? [])]
			.sort((a, b) => b.version - a.version)
			.find((i) => i.quote)?.quote;
		await ctx.db.insert("memory_do_not_record", {
			createdAt: now,
			emotionalProfileId: profileId,
			forgetId,
			itemText: item.text,
			text: quote ?? item.text,
		});
	}
	const workflowId = await workflow.start(
		ctx,
		internal.memory.forget.forgetWorkflow,
		{ forgetId, sessionIds, undoMs: UNDO_WINDOW_MS }
	);
	await ctx.db.patch("memory_forgets", forgetId, { workflowId });
	// The gate hides the profile's lines citing them now; the rebuild writes
	// the profile again without them (#1083).
	await queueProfileBuild(ctx, profileId);
	return { forgetId, purgeAt };
}

/**
 * Undo a forget of theirs still inside its window: the items back for every
 * reader, the entries off the do-not-record list, the workflow cancelled and
 * the episodes rebuilt with their words. False once it is too late.
 */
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
	for (const id of forget.itemIds) {
		const item = await ctx.db.get("memory_items", id);
		if (item?.forgetId === forgetId) {
			await ctx.db.patch("memory_items", id, { forgetId: undefined });
		}
	}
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

/**
 * Put a topic on the do-not-record list in their words (#1081): extraction
 * never learns an item that mentions all of it, and every episode rebuild
 * leaves out a sentence that does. With the forget of the items it covered,
 * undoing that forget takes the entry back too. A topic already on the list
 * for good is not written again.
 */
export async function recordTopic(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	topic: string,
	forgetId?: Id<"memory_forgets">
): Promise<void> {
	const lowered = topic.toLowerCase();
	const entries = await ctx.db
		.query("memory_do_not_record")
		.withIndex("by_emotionalProfileId", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.order("desc")
		.take(DO_NOT_RECORD_LIMIT);
	// Only an entry no undo can take back stands in for this one: another
	// forget's entry leaves with that forget.
	const kept = entries.some(
		(e) => e.forgetId === undefined && e.text.toLowerCase() === lowered
	);
	if (!kept) {
		await ctx.db.insert("memory_do_not_record", {
			createdAt: Date.now(),
			emotionalProfileId: profileId,
			forgetId,
			text: topic,
		});
	}
}

/** The do-not-record entries a forget wrote. */
const entriesOf = (ctx: MutationCtx, forget: Doc<"memory_forgets">) =>
	ctx.db
		.query("memory_do_not_record")
		.withIndex("by_forgetId", (q) => q.eq("forgetId", forget._id))
		.collect();

/**
 * The hard purge, once the undo window is over: every version of the
 * forgotten items, their lane entries and the outcome events that credited
 * them go; the do-not-record entries stay, no longer undoable. Anything
 * built from the items (#1083's memory profile lines that cite them) fails the gate
 * once they are gone. Returns the sessions whose episodes to rebuild. A
 * forget undone or drained already purges nothing.
 */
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
		// No stored profile line outlives the items it cites (#1083).
		await dropLinesCiting(ctx, forget.emotionalProfileId, deleted);
		// The entries stay on the list for good, no longer undoable.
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
