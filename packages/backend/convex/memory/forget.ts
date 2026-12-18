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

// =============================================================
// FORGET (#1080, ADR 0012): hide at once, undo for seven days, then purge.
//
// - Forgetting an item marks every version of its chain `forgetId`; the
//   gate's `itemInReach` then keeps it from every reader at once (recall,
//   the screen, corrections, the memory profile).
// - It writes a do-not-record entry in their words (the item's quote when it
//   says enough to mean this item alone, `entryText`, with its sentence
//   beside it), so extraction never learns it again and every rebuild of an
//   episode leaves those words out.
// - A durable workflow rebuilds its source episodes at once, waits out the
//   undo window, purges the chain (rows, lane entries, outcome events) and
//   rebuilds the episodes again. Only the do-not-record entry stays.
// - Undo inside the window cancels the workflow, shows the item again, takes
//   the entry back and rebuilds the episodes with their words.
//
// A topic (#1081) is one `forgetItems` call with the items its preview
// showed, plus `recordTopic`: one undo takes all of it back.
//
// An item rests on the session it was first told in; a repeat sighting
// keeps that `sessionId`. So the forget also scans the user's sessions, a
// page at a time on the memory pool, for every other one whose words hold
// what it forgets, by the rule each rebuild applies (`mentionsForgotten`),
// and adds them to the forget: the at-once rebuild, undo and the purge's
// rebuild then cover them as they cover the items' own sessions.
//
// The mark is the `memory_forgets` row's id; `undoForget` clears it within
// `UNDO_WINDOW_MS` (7 days), and `purgeForgotten` deletes the rows after it.
// Each entry carries its `itemText` and `forgetId`, and its `quote` when that
// is under three words: too short to block by, it still cuts the sentence
// that holds it and says what the item says, and every sentence holding it in
// the session it was said in (`sessionId`). Extraction treats an entry as a
// never-again and `episodicMemory` cuts its sentences (memory/forgetPolicy.ts).
// Every forget, and a topic with no items, runs `scanMentions` on the memory
// pool, `MENTION_PAGE` (50) sessions a page, never a crisis session, adding
// to the forget's `sessionIds`.
//
// What Xolace remembers reads and acts through memory/remember.ts; a
// correction from the screen (`correctOnScreen`) is a new version with
// source `user`. Confirm, decline, forget and undo queue a profile build; the
// purge drops the profile lines citing what it deletes (`dropLinesCiting`).
// =============================================================

/** How long a forget can be undone. */
export const UNDO_WINDOW_MS = 7 * 24 * 3_600_000;

const workflow = new WorkflowManager(components.workflow);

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

/**
 * Every version of an item's chain, this user's only. Read whole, never a
 * capped slice: a chain grows one per correction, and the newest is the one
 * readers see.
 */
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
	// A Talk judged elevated since it taught an item keeps the quote the row
	// still holds (the gate's `keptItem` hides it from readers).
	const wordsPrivate = new Set<Id<"sessions">>();
	for (const sessionId of sessionIds) {
		const session = await ctx.db.get("sessions", sessionId);
		if (session && isCrisisSession(session)) {
			wordsPrivate.add(sessionId);
		}
	}
	for (const [n, item] of items.entries()) {
		// Their own words where it rests on some: the newest version's quote,
		// never one from a session whose words stay private.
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
	const entries = await doNotRecordOf(ctx, profileId);
	// Only an entry no undo can take back stands in for this one: another
	// forget's entry leaves with that forget.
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
		// With a forget, its own scan reads this entry too (it runs once this
		// commits); without one, the topic's sessions still go without it.
		if (!forgetId) {
			await scanForMentions(ctx, { entryId, profileId });
		}
	}
}

/** Sessions one scan step reads: each is one document and its words. */
const MENTION_PAGE = 50;

/** The most entries one forget writes: an entry per item, plus its topic. */
const FORGET_ENTRIES = 200;

/** What a scan looks for: a forget's entries, or one topic entry alone. */
const scanArgs = {
	cursor: v.union(v.string(), v.null()),
	entryId: v.optional(v.id("memory_do_not_record")),
	forgetId: v.optional(v.id("memory_forgets")),
	profileId: v.id("emotional_profiles"),
};

/** Start the scan for sessions that mention what was just forgotten. */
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

/**
 * One page of the user's sessions, oldest first, and those whose episode
 * holds words of theirs that mention what this scan looks for. Never a
 * crisis session, a burned one, or one from before memory was last turned
 * back on: their episodes hold no words. Done at once when what it looks
 * for is gone (undone, cleared or purged) or memory is off.
 */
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
		/** How many sessions this page read. */
		read: v.number(),
		sessionIds: v.array(v.id("sessions")),
	}),
});

/**
 * Add the sessions a scan found to its forget, so undo and the purge rebuild
 * them too; returns the ones new to it. Nothing once the forget is gone: an
 * undo already rebuilt what it held, and these were never rebuilt without
 * the words. Without a forget (a topic alone), all of them.
 */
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

/**
 * One step of the scan, on the memory pool: read a page, add what it found
 * to the forget, rebuild those episodes without the words (an embedding
 * each, recorded in the cost ledger as every rebuild is; no model call),
 * then queue the next page.
 */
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
		// No stored profile line outlives the items it cites (#1083), nor a
		// check-in its event (#1084).
		await dropLinesCiting(ctx, forget.emotionalProfileId, deleted);
		await deleteCheckIns(ctx, deleted);
		// Their semantic profile may hold what they forgot: no reader gets it
		// back once this forget and its entries are gone.
		await cutSemanticProfile(ctx, forget.emotionalProfileId);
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
