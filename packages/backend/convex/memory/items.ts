import { defineBatchWorkerValidators, ping } from "@convex-dev/batch-worker";
import { vOnCompleteArgs } from "@convex-dev/workpool";
import { type Infer, v } from "convex/values";
import { components, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { MEMORY_ITEMS_MODEL, requestMemoryItems } from "../ai/memoryItems";
import {
	buildExtractionPrompt,
	type ExtractionSession,
	isExtractionReply,
	parseExtractionCorrections,
	parseExtractionReply,
} from "../ai/prompts/memoryItems";
import { extractTextFromResponse } from "../ai/providers/anthropic";
import { keepsWordsPrivate } from "../ai/safeguard";
import { queueRewrite } from "../followUps/rewrite";
import { hasPremium } from "../lib/premium";
import { clientNow, queryNowArg } from "../lib/queryClock";
import {
	ITEM_STATUS,
	NO_GRANULAR_LABEL,
	NO_PRIMARY_EMOTION,
	rag,
} from "../rag";
import {
	deleteCheckIns,
	planCheckIn,
	planMomentEventCheckIn,
	toldOnOf,
} from "./checkIns";
import {
	aboutFeeling,
	admitCorrection,
	isCorrectable,
} from "./correctionPolicy";
import { recordAnthropicCall, recordEmbedding } from "./costLedger";
import {
	type MemoryCostFeature,
	memoryCostFeatureValidator,
} from "./costPrices";
import { DO_NOT_RECORD_HINT, doNotRecordOf, wordsToBlock } from "./doNotRecord";
import { ITEM_KEY_PREFIX } from "./episodes";
import { calendarDay, eventExpiresAt, movedEventText } from "./eventPolicy";
import {
	memoryAccess,
	memoryReaderValidator,
	memorySetting,
	memoryUnchanged,
	rememberedItems,
	timezoneOf,
} from "./gate";
import {
	admitItems,
	onDoNotRecord,
	type ProposedItem,
	plainWords,
} from "./itemPolicy";
import {
	type MemoryItemEvent,
	type MemoryItemMoment,
	memoryItemEventValidator,
	memoryItemMomentValidator,
	memoryItemOriginValidator,
	memoryItemStatusValidator,
	memoryItemToolValidator,
	memoryItemTypeValidator,
} from "./itemValidators";
import { seenAgain } from "./momentPolicy";
import { memoryPool } from "./pools";
import { dropLinesCiting, queueProfileBuild } from "./profileStore";
import { extractionOf, teaches, UNSCREENED_STATES } from "./readMarks";
import { itemLaneEntry } from "./tools";

// =============================================================
// MEMORY ITEMS (#1078, ADR 0013): extraction and the store.
//
// A finished session is queued (`enqueueExtraction`, beside the episode
// ingest). The memory Batch Worker gathers the queue, debounced, and hands
// each user's sessions to one `extractForUser` run on the low-priority
// memory pool: one model call per user per batch, never on a user's path.
// Each session is read once; a reopened Talk only from its new turns, and
// only once its remade mirror has a verdict (`screenedThrough`).
//
// No failure leaves a session unread or half kept. An unreadable reply
// throws, so the pool retries it (`MEMORY_RETRY` in memory/pools.ts, 5 s to
// 135 s apart). A reply cut at its length limit (`stop_reason: max_tokens`)
// is read again in two halves; a lone session is asked once more with double
// the limit, then marked read with nothing kept and a `console.error`. A run
// that fails past the pool's retries is tried again by `extractionDone`
// (30 min, 2 h, 8 h later), then given up with a `console.error`. An item
// whose embed fails is kept, and `embedItems` tries it again (1 min, 10 min,
// 1 h later, only while it still belongs: `itemBelongs`), then gives up with
// a `console.error`. A run that fails after marking a long Talk read through
// a part queues the Talk's next part first (`queueNextParts`), in the
// backfill too.
//
// What may be kept is the extraction policy's (`memory/itemPolicy.ts`), and
// every reader goes through the gate (`rememberedItems`, the item lane of
// `recall`). Purged with its session (lib/sessionCascade.ts), by turning
// memory off (memory/purge.ts), the data wipe and account deletion
// (`drainMemoryItems`).
// =============================================================

/** The memory Batch Worker's name for item extraction. */
const WORKER = "memoryItems";

/**
 * How long the worker waits after a session finishes before it reads the
 * queue: sessions a user finishes close together go in one call.
 */
export const EXTRACTION_DEBOUNCE_MS = 60_000;

/** Queue rows claimed per worker run. */
const QUEUE_BATCH = 100;

/** Sessions read in one model call; the rest wait for the next batch. */
export const SESSIONS_PER_CALL = 8;

/**
 * A session's words in one call. A reflection is cut beyond it; a long Talk
 * is read in parts this size, its next part queued once one is kept.
 */
const MAX_SESSION_CHARS = 6000;

/**
 * How long a run that failed past the pool's retries waits before each of
 * its later rounds; past the last it is given up, and logged.
 */
const RETRY_ROUNDS_MS = [30 * 60_000, 2 * 3_600_000, 8 * 3_600_000];

/** Known items shown to the model, newest first. */
const KNOWN_ITEMS = 60;

/**
 * How many latest items a repeat is looked for among: the items shown to the
 * model, and room for the ones it was not shown.
 */
const REPEAT_SEARCH = KNOWN_ITEMS * 4;

/** A page of rows drained by a purge, per transaction. */
const PURGE_PAGE = 100;

/** The RAG key of an item's entry. */
export const itemKey = (id: Id<"memory_items">) => `${ITEM_KEY_PREFIX}${id}`;

/**
 * The last turn a finished screening covered (#1082 review): a reopened
 * Talk's new turns wait for its next verdict, whose finish queues them.
 * Undefined: every turn.
 */
function screenedThrough(session: Doc<"sessions">): number | undefined {
	return session.talkFromSeq !== undefined &&
		UNSCREENED_STATES.has(session.state)
		? session.talkFromSeq - 1
		: undefined;
}

/**
 * Whether a session read before a model call may still teach this user's
 * memory when its reply lands: still there, still theirs, still kept. A wipe
 * or a deletion in between leaves its words nothing to be saved as.
 */
async function stillTeaches(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">
): Promise<boolean> {
	const session = await ctx.db.get("sessions", sessionId);
	return Boolean(
		session && session.emotionalProfileId === profileId && teaches(session)
	);
}

// ---------------------------------------------------------------
// The queue and the Batch Worker
// ---------------------------------------------------------------

/**
 * Queue a finished session for item extraction. Scheduled beside the
 * episode ingest; nothing for a crisis session, with memory off, a session
 * already waiting, or a reflection already read (a Talk is queued again, to
 * read its new turns).
 */
export const enqueueExtraction = internalMutation({
	args: {
		/** Queued by the memory backfill (#1086): its reading is that cost. */
		backfill: v.optional(v.boolean()),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { backfill, sessionId }) => {
		const session = await ctx.db.get("sessions", sessionId);
		if (!(session && teaches(session))) {
			return null;
		}
		const profileId = session.emotionalProfileId;
		if (!(await memorySetting(ctx, profileId)).personalMemory) {
			return null;
		}
		const waiting = await ctx.db
			.query("memory_item_queue")
			.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
			.first();
		if (waiting) {
			if (waiting.backfill && !backfill) {
				await ctx.db.patch("memory_item_queue", waiting._id, {
					backfill: undefined,
				});
			}
			return null;
		}
		if (session.entryType !== "talk" && (await extractionOf(ctx, sessionId))) {
			return null;
		}
		await ctx.db.insert("memory_item_queue", {
			...(backfill ? { backfill } : {}),
			emotionalProfileId: profileId,
			sessionId,
		});
		await ping(ctx, components.batchWorker, {
			config: { debounceMs: EXTRACTION_DEBOUNCE_MS },
			name: WORKER,
			workerMutation: internal.memory.items.claimExtractions,
			workQuery: internal.memory.items.extractionWork,
		});
		return null;
	},
	returns: v.null(),
});

const queued = defineBatchWorkerValidators({
	batch: {
		rows: v.array(
			v.object({
				backfill: v.optional(v.boolean()),
				emotionalProfileId: v.id("emotional_profiles"),
				id: v.id("memory_item_queue"),
				sessionId: v.id("sessions"),
			})
		),
	},
	cursor: v.number(),
});

/** The Batch Worker's work query: the sessions waiting, oldest first. */
export const extractionWork = internalQuery({
	args: queued.vQueryArgs,
	handler: async (ctx) => {
		const rows = await ctx.db.query("memory_item_queue").take(QUEUE_BATCH);
		if (rows.length === 0) {
			return { kind: "idle" as const };
		}
		return {
			batch: {
				rows: rows.map((r) => ({
					...(r.backfill ? { backfill: true } : {}),
					emotionalProfileId: r.emotionalProfileId,
					id: r._id,
					sessionId: r.sessionId,
				})),
			},
			kind: "work" as const,
		};
	},
	returns: queued.vQueryReturns,
});

/**
 * The Batch Worker's worker: claim the waiting sessions (the work query reads
 * a stale snapshot, so only rows still here) and start one extraction per
 * user on the memory pool.
 */
export const claimExtractions = internalMutation({
	args: queued.vMutationArgs,
	handler: async (ctx, { rows }) => {
		// Per user, and the backfill's sessions apart: theirs are its cost.
		const byUser = new Map<
			string,
			{
				backfill: boolean;
				profileId: Id<"emotional_profiles">;
				sessionIds: Id<"sessions">[];
			}
		>();
		for (const row of rows) {
			// The row as it is now: a live finish may have cleared `backfill`.
			const queuedRow = await ctx.db.get("memory_item_queue", row.id);
			if (!queuedRow) {
				continue;
			}
			await ctx.db.delete("memory_item_queue", row.id);
			const backfill = queuedRow.backfill === true;
			const key = `${row.emotionalProfileId}|${backfill}`;
			const group = byUser.get(key) ?? {
				backfill,
				profileId: row.emotionalProfileId,
				sessionIds: [],
			};
			if (!group.sessionIds.includes(row.sessionId)) {
				group.sessionIds.push(row.sessionId);
			}
			byUser.set(key, group);
		}
		for (const { backfill, profileId, sessionIds } of byUser.values()) {
			for (let i = 0; i < sessionIds.length; i += SESSIONS_PER_CALL) {
				await startExtraction(ctx, {
					...(backfill ? { backfill } : {}),
					profileId,
					round: 0,
					sessionIds: sessionIds.slice(i, i + SESSIONS_PER_CALL),
				});
			}
		}
		return null;
	},
	returns: queued.vMutationReturns,
});

/** One claimed extraction, and which round of tries it is on. */
const extractionRunValidator = v.object({
	backfill: v.optional(v.boolean()),
	profileId: v.id("emotional_profiles"),
	round: v.number(),
	sessionIds: v.array(v.id("sessions")),
});

/**
 * Start a claimed extraction on the memory pool. Its queue rows are gone by
 * now, so the pool's word on it (`extractionDone`) is what tries it again.
 */
async function startExtraction(
	ctx: MutationCtx,
	run: Infer<typeof extractionRunValidator>
): Promise<void> {
	const { round, ...args } = run;
	const runAfter = RETRY_ROUNDS_MS[round - 1];
	await memoryPool.enqueueAction(
		ctx,
		internal.memory.items.extractForUser,
		args,
		{
			context: run,
			onComplete: internal.memory.items.extractionDone,
			...(runAfter === undefined ? {} : { runAfter }),
		}
	);
}

/**
 * The pool's word on an extraction: one that failed past its retries is
 * tried again later, a few rounds, so an outage leaves no session unread.
 */
export const extractionDone = internalMutation({
	args: vOnCompleteArgs(extractionRunValidator),
	handler: async (ctx, { context, result }) => {
		if (result.kind !== "failed") {
			return null;
		}
		if (context.round >= RETRY_ROUNDS_MS.length) {
			console.error(
				`Memory extraction given up after ${context.round + 1} rounds: ` +
					`${context.sessionIds.length} session(s) unread. ${result.error}`
			);
			return null;
		}
		await startExtraction(ctx, { ...context, round: context.round + 1 });
		return null;
	},
	returns: v.null(),
});

// ---------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------

/**
 * What one session gives extraction: its new words, how far they go, and the
 * day they were said where they are (#1084). A Talk's part holds one day's
 * words: a turn said on another day (past midnight, or a reopened Talk) starts
 * the next part, so "tomorrow" is always dated from the day it was said.
 */
async function sessionWords(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	from: number | undefined,
	timezone: string | undefined
): Promise<{
	text: string;
	throughSeq?: number;
	more: boolean;
	/** The day every word in this part was said: it dates "Thursday". */
	day: string;
}> {
	if (session.entryType !== "talk") {
		return {
			day: calendarDay(session.createdAt, timezone),
			more: false,
			text: (session.rawInput ?? "").slice(0, MAX_SESSION_CHARS),
		};
	}
	const turns = ctx.db
		.query("talk_turns")
		.withIndex("by_session_and_seq", (q) =>
			from === undefined
				? q.eq("sessionId", session._id)
				: q.eq("sessionId", session._id).gt("seq", from)
		);
	// The new turns in order, up to a part's worth of their words: the rest
	// is the next part's, so no turn is skipped however long the Talk.
	const lines: string[] = [];
	let size = 0;
	let throughSeq: number | undefined;
	// The part's day: its first words', or the session's before any.
	let day: string | undefined;
	const screened = screenedThrough(session);
	for await (const turn of turns) {
		if (screened !== undefined && turn.seq > screened) {
			break;
		}
		const line = turn.role === "person" ? turn.text : "";
		const said = line ? calendarDay(turn._creationTime, timezone) : undefined;
		if (
			line &&
			lines.length > 0 &&
			(size + line.length > MAX_SESSION_CHARS || said !== day)
		) {
			return {
				day: day ?? calendarDay(session.createdAt, timezone),
				more: true,
				text: lines.join("\n"),
				throughSeq,
			};
		}
		if (line) {
			lines.push(line.slice(0, MAX_SESSION_CHARS));
			size += line.length + 1;
			day ??= said;
		}
		throughSeq = turn.seq;
	}
	if (throughSeq === undefined) {
		// A Talk from before its transcript was kept: its words, once.
		return {
			day: calendarDay(session.createdAt, timezone),
			more: false,
			text:
				from === undefined
					? (session.rawInput ?? "").slice(0, MAX_SESSION_CHARS)
					: "",
		};
	}
	return {
		day: day ?? calendarDay(session.createdAt, timezone),
		more: false,
		text: lines.join("\n"),
		throughSeq,
	};
}

const extractionSessionValidator = v.object({
	/**
	 * The day the words read were said, where they are (#1084): a reopened
	 * Talk's new turns date "Thursday" from their own day.
	 */
	day: v.optional(v.string()),
	/** When the session was last marked read, as this read saw it. */
	markedAt: v.optional(v.number()),
	/** A long Talk with words past this part, read next. */
	more: v.boolean(),
	peopleOnly: v.boolean(),
	sessionId: v.id("sessions"),
	/** A Talk: extraction keeps its corrections (#1082); a vent reads its own. */
	talk: v.optional(v.boolean()),
	text: v.string(),
	throughSeq: v.optional(v.number()),
});

const knownItemValidator = v.object({
	/** An upcoming event's day (#1084): a new day is a new version. */
	event: v.optional(memoryItemEventValidator),
	id: v.id("memory_items"),
	/** How much it matters (#1082: what a correction of it is weighed by). */
	importance: v.optional(v.number()),
	/** When an anticipated moment comes round (#1087): its repeat is a sighting. */
	moment: v.optional(memoryItemMomentValidator),
	origin: memoryItemOriginValidator,
	status: memoryItemStatusValidator,
	text: v.string(),
	type: memoryItemTypeValidator,
});

/** What every extraction reads beside the words: see `extractionContext`. */
export const extractionContextFields = {
	doNotRecord: v.array(v.string()),
	doNotRecordHint: v.array(v.string()),
	known: v.array(knownItemValidator),
};

/**
 * What one extraction reads, in one transaction: the sessions with new words
 * that may teach memory, the items already kept (declined ones too, so they
 * are not proposed again) and the do-not-record list. Null with memory off.
 */
export const extractionInput = internalQuery({
	args: {
		// The action's clock, for which events are over (lib/queryClock.ts).
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
		sessionIds: v.array(v.id("sessions")),
	},
	handler: async (ctx, { now, profileId, sessionIds }) => {
		const setting = await memorySetting(ctx, profileId);
		if (!setting.personalMemory) {
			return null;
		}
		// Each session's day where they are, so "Thursday" has a date (#1084).
		const timezone = await timezoneOf(ctx, profileId);
		const sessions: Infer<typeof extractionSessionValidator>[] = [];
		for (const sessionId of sessionIds) {
			const session = await ctx.db.get("sessions", sessionId);
			if (
				!(
					session &&
					session.emotionalProfileId === profileId &&
					teaches(session) &&
					session.createdAt >= setting.since
				)
			) {
				continue;
			}
			const done = await extractionOf(ctx, sessionId);
			if (done && session.entryType !== "talk") {
				continue;
			}
			const words = await sessionWords(
				ctx,
				session,
				done?.throughSeq,
				timezone
			);
			sessions.push({
				...words,
				...(done ? { markedAt: done.extractedAt } : {}),
				// An elevated Talk keeps its words private: it teaches memory
				// only who is in their life and what is coming up for them
				// (crisis sessions never get here).
				peopleOnly: keepsWordsPrivate(
					session.entryType,
					session.safeguardLevel
				),
				sessionId,
				talk: session.entryType === "talk",
			});
		}
		return {
			...(await extractionContext(ctx, profileId, clientNow(now))),
			generation: setting.generation,
			sessions,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			...extractionContextFields,
			generation: v.number(),
			sessions: v.array(extractionSessionValidator),
		})
	),
});

/**
 * What the model reads beside the words, and the code checks it by: the
 * items already kept (declined ones too, so they are not proposed again)
 * and the do-not-record list.
 */
export async function extractionContext(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<{
	doNotRecord: string[];
	doNotRecordHint: string[];
	known: Infer<typeof knownItemValidator>[];
}> {
	const known = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_latest", (q) =>
			q.eq("emotionalProfileId", profileId).eq("latest", true)
		)
		.order("desc")
		.take(KNOWN_ITEMS);
	const doNotRecord = await doNotRecordOf(ctx, profileId);
	return {
		// Every entry, for the code check: a forgotten item's sentence is
		// matched too (#1080).
		doNotRecord: doNotRecord.flatMap(wordsToBlock),
		// The newest few, for the model: a hint, never the check (#1081).
		doNotRecordHint: doNotRecord
			.slice(-DO_NOT_RECORD_HINT)
			.reverse()
			.flatMap(wordsToBlock),
		// A forgotten item is never shown to the model again (#1080), nor an
		// expired one, so a new event is never read as a past one's repeat
		// (#1084).
		known: known
			.filter(
				(k) =>
					k.forgetId === undefined &&
					!(k.expiresAt !== undefined && k.expiresAt <= now)
			)
			.map((k) => ({
				...(k.event ? { event: k.event } : {}),
				id: k._id,
				importance: k.importance,
				...(k.moment ? { moment: k.moment } : {}),
				origin: k.origin,
				status: k.status,
				text: k.text,
				type: k.type,
			})),
	};
}

/**
 * Extract the items a user's finished sessions hold: one model call, the
 * policy over its reply, then the store and the item lane. Runs on the memory
 * pool, which retries a failed run (and `extractionDone` tries one that
 * failed past those again later); nothing is marked read until the items
 * land, so a retry reads the same words again.
 */
export const extractForUser = internalAction({
	args: {
		/** Sessions the memory backfill queued (#1086): read as its cost. */
		backfill: v.optional(v.boolean()),
		profileId: v.id("emotional_profiles"),
		sessionIds: v.array(v.id("sessions")),
	},
	handler: async (ctx, { backfill, profileId, sessionIds }) => {
		const more = await extractSessions(ctx, profileId, sessionIds, {
			backfill,
		});
		// A long Talk's next part: queued only now its last part is marked.
		await queueNextParts(ctx, more, backfill);
		return null;
	},
	returns: v.null(),
});

/**
 * Queue long Talks' next parts for the live path. A Talk marked read through
 * one part is no longer the backfill's to find (`awaitsExtraction`), so a run
 * that fails after marking it queues the rest before it throws.
 */
export async function queueNextParts(
	ctx: Pick<ActionCtx, "runMutation">,
	sessionIds: Id<"sessions">[],
	backfill?: boolean
): Promise<void> {
	for (const sessionId of sessionIds) {
		await ctx.runMutation(internal.memory.items.enqueueExtraction, {
			...(backfill ? { backfill } : {}),
			sessionId,
		});
	}
}

/**
 * One extraction of these sessions, as the live queue runs it and the memory
 * backfill (#1086) reuses it: the read, one model call through the policy,
 * the save and the item lane. A reply cut short at its length limit would
 * fail alike on every retry, so the sessions are read again in two halves; a
 * lone session is asked for once more with a longer limit, then marked read.
 * Returns the long Talks with words still to read, for the caller to read
 * next.
 */
export async function extractSessions(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	sessionIds: Id<"sessions">[],
	opts: {
		/** The backfill's run: its calls are its own cost, and so is the build. */
		backfill?: boolean;
	} = {}
): Promise<Id<"sessions">[]> {
	const feature: MemoryCostFeature = opts.backfill
		? "backfill"
		: "memory_items";
	// Read before the words: a wipe after this leaves the reply nothing.
	const readAt = Date.now();
	const input = await ctx.runQuery(internal.memory.items.extractionInput, {
		now: readAt,
		profileId,
		sessionIds,
	});
	if (!input) {
		return [];
	}
	const marks = input.sessions.map((s) => ({
		...(s.markedAt === undefined ? {} : { markedAt: s.markedAt }),
		sessionId: s.sessionId,
		throughSeq: s.throughSeq,
	}));
	const sessions = input.sessions.filter((s) => s.text.trim());
	let proposed: Proposal = { corrections: [], items: [] };
	if (sessions.length > 0) {
		const asked = {
			doNotRecord: input.doNotRecord,
			doNotRecordHint: input.doNotRecordHint,
			known: input.known,
			sessions,
		};
		let reply = await propose(ctx, profileId, feature, asked);
		if (reply === null && sessions.length === 1) {
			// Nothing left to halve: asked once more with room for a longer
			// reply. Cut again, the session is marked read with nothing kept,
			// since every later try would be cut the same way.
			reply = await propose(ctx, profileId, feature, asked, { roomy: true });
			if (reply === null) {
				console.error(
					"Memory extraction: one session's reply ran past its length " +
						`limit twice; nothing kept from session ${sessions[0]?.sessionId}`
				);
				reply = { corrections: [], items: [] };
			}
		}
		if (reply === null) {
			// Nothing is kept from the cut reply: each half is read afresh, the
			// sessions with no words to read going with the first.
			const second = sessions
				.slice(Math.ceil(sessions.length / 2))
				.map((s) => s.sessionId);
			const first = input.sessions
				.map((s) => s.sessionId)
				.filter((id) => !second.includes(id));
			const more = await extractSessions(ctx, profileId, first, opts);
			try {
				return [
					...more,
					...(await extractSessions(ctx, profileId, second, opts)),
				];
			} catch (error) {
				// The first half is marked read by now, so no retry hands its
				// long Talks back: their next parts go to the queue first.
				await queueNextParts(ctx, more, opts.backfill);
				throw error;
			}
		}
		proposed = reply;
	}
	const saved = await ctx.runMutation(internal.memory.items.saveItems, {
		...(opts.backfill ? { backfill: true } : {}),
		...(proposed.corrections.length > 0
			? { corrections: proposed.corrections }
			: {}),
		generation: input.generation,
		items: proposed.items,
		marks,
		profileId,
		readAt,
	});
	await embedKept(ctx, profileId, input.generation, saved, feature);
	return input.sessions.filter((s) => s.more).map((s) => s.sessionId);
}

/** Put items just kept in the item lane, trying a failed embed again later. */
export async function embedKept(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	generation: number,
	saved: LaneItem[],
	feature: MemoryCostFeature
): Promise<void> {
	const failed: LaneItem[] = [];
	for (const item of saved) {
		if (!(await embedItem(ctx, profileId, generation, item, feature))) {
			failed.push(item);
		}
	}
	await retryEmbedding(ctx, {
		attempt: 0,
		feature,
		generation,
		items: failed,
		profileId,
	});
}

/** An item as the item lane takes it. */
interface LaneItem {
	id: Id<"memory_items">;
	importance: number;
	label?: string;
	text: string;
}

/** The item lane's entries, as a save returns them to embed. */
export const laneItemsValidator = v.array(
	v.object({
		id: v.id("memory_items"),
		importance: v.number(),
		label: v.optional(v.string()),
		text: v.string(),
	})
);

/** One admitted item, its links resolved to the items they name. */
export type SavedItem = Omit<ProposedItem, "sameAs" | "updates"> & {
	sameAs?: Id<"memory_items">;
	updates?: Id<"memory_items">;
};

export const savedItemValidator = v.object({
	event: v.optional(memoryItemEventValidator),
	importance: v.number(),
	moment: v.optional(memoryItemMomentValidator),
	origin: memoryItemOriginValidator,
	quote: v.optional(v.string()),
	sameAs: v.optional(v.id("memory_items")),
	text: v.string(),
	tool: v.optional(memoryItemToolValidator),
	type: memoryItemTypeValidator,
	updates: v.optional(v.id("memory_items")),
});

/**
 * What extraction proposes, through its policies: items, and corrections of
 * known items (#1082) through the correction policy.
 */
export interface Proposal {
	corrections: {
		sessionId: Id<"sessions">;
		id: Id<"memory_items">;
		quote: string;
		text: string;
	}[];
	items: { sessionId: Id<"sessions">; item: SavedItem; day?: string }[];
}

/** A correction's weight when a known item from an older read carries none. */
const DEFAULT_CORRECTED_IMPORTANCE = 0.6;

/**
 * The model's proposal for these sessions, through the extraction policy.
 * Null when the reply was cut short at its length limit: asking again for the
 * same sessions would be cut short again.
 */
export async function propose(
	ctx: Parameters<typeof recordAnthropicCall>[0],
	profileId: Id<"emotional_profiles">,
	feature: MemoryCostFeature,
	input: {
		sessions: (ExtractionSession & {
			sessionId: Id<"sessions">;
			talk?: boolean;
		})[];
		known: Infer<typeof knownItemValidator>[];
		/** Every entry: what the code check refuses by. */
		doNotRecord: string[];
		/** The newest entries only: a hint for the model, never the check. */
		doNotRecordHint: string[];
	},
	opts: { roomy?: boolean } = {}
): Promise<Proposal | null> {
	const refs = input.known.map((_, i) => `i${i + 1}`);
	const idOf = new Map(refs.map((ref, i) => [ref, input.known[i]?.id]));
	const prompt = buildExtractionPrompt({
		doNotRecord: input.doNotRecordHint,
		known: input.known.map((k, i) => ({ ...k, ref: refs[i] ?? "" })),
		sessions: input.sessions,
	});
	// Read before the call: the ledger keeps a call after a wipe by it.
	const startedAt = Date.now();
	const response = await requestMemoryItems(prompt, opts);
	await recordAnthropicCall(ctx, {
		feature,
		model: MEMORY_ITEMS_MODEL,
		profileId,
		response,
		startedAt,
	});
	if (response.stop_reason === "max_tokens") {
		return null;
	}
	const raw = extractTextFromResponse(response);
	// Thrown before any mark is kept: the pool tries these words again.
	if (!isExtractionReply(raw)) {
		throw new Error("Memory extraction: the reply was not a whole answer");
	}
	const parsed = parseExtractionReply(raw, {
		refs,
		sessions: input.sessions.length,
	});
	// One correction per item: the first a Talk holds and the policy admits,
	// so a vent's (never kept here) can't crowd out a Talk's.
	const correctedIds = new Set<Id<"memory_items">>();
	const corrections = parseExtractionCorrections(raw, {
		refs,
		sessions: input.sessions.length,
	}).flatMap((c) => {
		const known = input.known[refs.indexOf(c.ref)];
		const session = input.sessions[c.session - 1];
		// A vent's corrections were read beside its classifier (ai/process.ts).
		if (!(known && session?.talk) || correctedIds.has(known.id)) {
			return [];
		}
		const admitted = admitCorrection(
			{
				item: {
					importance: known.importance ?? DEFAULT_CORRECTED_IMPORTANCE,
					text: known.text,
					type: known.type,
				},
				quote: c.quote,
				text: c.text,
			},
			{ crisis: false, peopleOnly: session.peopleOnly, text: session.text },
			input.doNotRecord
		);
		if (admitted) {
			correctedIds.add(known.id);
		}
		return admitted
			? [
					{
						id: known.id,
						quote: admitted.quote,
						sessionId: session.sessionId,
						text: c.text,
					},
				]
			: [];
	});
	const items = input.sessions.flatMap((session, i) => {
		const mine = parsed.filter((p) => p.session === i + 1).map((p) => p.item);
		return admitItems(
			mine,
			{
				crisis: false,
				day: session.day,
				peopleOnly: session.peopleOnly,
				text: session.text,
			},
			input.doNotRecord
		).map(({ sameAs, updates, ...item }) => ({
			item: {
				...item,
				...(sameAs && idOf.get(sameAs) ? { sameAs: idOf.get(sameAs) } : {}),
				...(updates && idOf.get(updates) ? { updates: idOf.get(updates) } : {}),
			},
			...(session.day ? { day: session.day } : {}),
			sessionId: session.sessionId,
		}));
	});
	return { corrections, items };
}

/** The same sentence, however it was cased or punctuated. */
const sameWords = (a: string, b: string) => plainWords(a) === plainWords(b);

/**
 * The do-not-record list as it is now, as words to refuse by: read in the
 * save itself, since a forget can land while the model reads (#1081). Not
 * read when there is nothing to save.
 */
async function blockedNow(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	toSave: unknown[]
): Promise<string[]> {
	return toSave.length > 0
		? (await doNotRecordOf(ctx, profileId)).flatMap(wordsToBlock)
		: [];
}

/**
 * Keep what extraction admitted, if memory is still as it was read: a new
 * item, a repeat (another sighting of the item it names, or of one saying the
 * same) or a change (a new version of the item it names). Never brings back
 * an item the user declined. Marks each session read, how far for a Talk.
 * Returns the items to embed.
 */
export const saveItems = internalMutation({
	args: {
		/** Saved by the memory backfill (#1086): the profile build is its cost. */
		backfill: v.optional(v.boolean()),
		/** Corrections of known items a session holds (#1082). */
		corrections: v.optional(
			v.array(
				v.object({
					id: v.id("memory_items"),
					quote: v.string(),
					sessionId: v.id("sessions"),
					text: v.string(),
				})
			)
		),
		generation: v.number(),
		items: v.array(
			v.object({
				/** The day the words were said (#1084): an event's told-on day. */
				day: v.optional(v.string()),
				item: savedItemValidator,
				sessionId: v.id("sessions"),
			})
		),
		marks: v.array(
			v.object({
				/** The read mark this read saw (absent: none yet). */
				markedAt: v.optional(v.number()),
				sessionId: v.id("sessions"),
				throughSeq: v.optional(v.number()),
			})
		),
		profileId: v.id("emotional_profiles"),
		/** When the words were read (absent from a run scheduled before it). */
		readAt: v.optional(v.number()),
	},
	handler: async (
		ctx,
		{ backfill, corrections, generation, items, marks, profileId, readAt }
	) => {
		if (
			!(await memoryUnchanged(ctx, profileId, generation)) ||
			(await beingErased(ctx, profileId, readAt))
		) {
			return [];
		}
		const now = Date.now();
		// A session another run marked read since this one read it: that run
		// kept these words already, so this one keeps nothing of it. One gone
		// since (deleted, no longer kept) keeps nothing either, not even a mark.
		const stale = new Set<Id<"sessions">>();
		for (const sessionId of new Set([
			...marks.map((m) => m.sessionId),
			...items.map((i) => i.sessionId),
			...(corrections ?? []).map((c) => c.sessionId),
		])) {
			if (!(await stillTeaches(ctx, profileId, sessionId))) {
				stale.add(sessionId);
			}
		}
		for (const mark of marks) {
			if (stale.has(mark.sessionId)) {
				continue;
			}
			// Reopened since the read: no turn past its last verdict is kept.
			const session = await ctx.db.get("sessions", mark.sessionId);
			const screened = session ? screenedThrough(session) : undefined;
			if (
				screened !== undefined &&
				mark.throughSeq !== undefined &&
				mark.throughSeq > screened
			) {
				stale.add(mark.sessionId);
				continue;
			}
			const done = await extractionOf(ctx, mark.sessionId);
			if (done?.extractedAt !== mark.markedAt) {
				stale.add(mark.sessionId);
				continue;
			}
			if (done) {
				await ctx.db.patch("memory_item_extractions", done._id, {
					extractedAt: now,
					throughSeq: mark.throughSeq ?? done.throughSeq,
				});
			} else {
				await ctx.db.insert("memory_item_extractions", {
					emotionalProfileId: profileId,
					extractedAt: now,
					sessionId: mark.sessionId,
					throughSeq: mark.throughSeq,
				});
			}
		}
		const toEmbed: {
			id: Id<"memory_items">;
			importance: number;
			label?: string;
			text: string;
		}[] = [];
		// What they forgot while the model read is refused here too (#1081).
		const blocked = await blockedNow(ctx, profileId, [
			...items,
			...(corrections ?? []),
		]);
		// A correction first: what they said is wrong goes before what is new.
		for (const { sessionId, ...correction } of (corrections ?? []).filter(
			(c) => !(stale.has(c.sessionId) || onDoNotRecord(c, blocked))
		)) {
			const corrected = await correctItems(
				ctx,
				profileId,
				sessionId,
				[correction],
				now,
				backfill ? await saidAt(ctx, sessionId, now) : now
			);
			toEmbed.push(...corrected.toEmbed);
		}
		const fresh = items.filter(
			(i) => !(stale.has(i.sessionId) || onDoNotRecord(i.item, blocked))
		);
		for (const { day, item, sessionId } of fresh) {
			const kept = await keepItem(
				ctx,
				profileId,
				sessionId,
				item,
				now,
				day,
				backfill
			);
			if (kept) {
				toEmbed.push(kept.entry);
			}
		}
		// A new item, a version or a second sighting: the memory profile may
		// change (#1083).
		if (fresh.length > 0 || toEmbed.length > 0) {
			await queueProfileBuild(ctx, profileId, { backfill });
		}
		// Each session read now: its follow-up may ask about what it told
		// memory, while it can still change unseen (#1104).
		for (const mark of marks) {
			if (!stale.has(mark.sessionId)) {
				await queueRewrite(ctx, mark.sessionId);
			}
		}
		return toEmbed;
	},
	returns: v.array(
		v.object({
			id: v.id("memory_items"),
			importance: v.number(),
			label: v.optional(v.string()),
			text: v.string(),
		})
	),
});

/**
 * Keep what extraction admitted from their own words on a check-in (#1109,
 * `memory/checkInNote.ts`), as a session's items: they rest on the session
 * the check-in asked about, and go with it. No read mark: that session's
 * own words were read already. Null when it no longer teaches memory.
 * Returns what to embed, and the new items (no new versions: those are an
 * older item's too).
 */
export async function keepToldWords(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">,
	items: { day?: string; item: SavedItem }[],
	now: number
): Promise<{ fresh: Id<"memory_items">[]; toEmbed: LaneItem[] } | null> {
	if (!(await stillTeaches(ctx, profileId, sessionId))) {
		return null;
	}
	const blocked = await blockedNow(ctx, profileId, items);
	const toEmbed: LaneItem[] = [];
	const fresh: Id<"memory_items">[] = [];
	for (const { day, item } of items.filter(
		(i) => !onDoNotRecord(i.item, blocked)
	)) {
		const kept = await keepItem(
			ctx,
			profileId,
			sessionId,
			item,
			now,
			day,
			false,
			true
		);
		if (kept) {
			toEmbed.push(kept.entry);
			if (kept.fresh) {
				fresh.push(kept.entry.id);
			}
		}
	}
	if (items.length > 0) {
		await queueProfileBuild(ctx, profileId);
	}
	return { fresh, toEmbed };
}

/**
 * The lane entries of items a check-in's note already kept (#1109), those
 * still theirs and newest: a retried save embeds them again rather than
 * keeping its words a second time.
 */
export async function keptToEmbed(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	ids: Id<"memory_items">[]
): Promise<LaneItem[]> {
	const entries: LaneItem[] = [];
	for (const id of ids) {
		const item = await latestItem(ctx, profileId, id);
		if (item) {
			entries.push({ id: item._id, ...itemLaneEntry(item) });
		}
	}
	return entries;
}

/** One latest item of this user, or null. */
async function latestItem(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	id: Id<"memory_items"> | undefined
): Promise<Doc<"memory_items"> | null> {
	const item = id ? await ctx.db.get("memory_items", id) : null;
	return item &&
		item.latest &&
		item.emotionalProfileId === profileId &&
		// Forgotten (#1080): never sighted, changed or corrected again.
		item.forgetId === undefined
		? item
		: null;
}

/** When an old session's words were said: when it was, not when it was read. */
const saidAt = async (
	ctx: QueryCtx,
	sessionId: Id<"sessions">,
	now: number
): Promise<number> =>
	Math.min(now, (await ctx.db.get("sessions", sessionId))?.createdAt ?? now);

/**
 * Whether an item rests on words said after `at`: an old session the memory
 * backfill reads (#1086) never changes or corrects what they said since.
 * Never so for a live read, whose words are said now.
 */
const saidSince = async (
	ctx: QueryCtx,
	item: Doc<"memory_items">,
	at: number
): Promise<boolean> =>
	((item.sessionId
		? (await ctx.db.get("sessions", item.sessionId))?.createdAt
		: undefined) ?? item.createdAt) > at;

async function keepItem(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">,
	item: SavedItem,
	now: number,
	/** The day the words were said (#1084), where they are. */
	toldOn?: string,
	/** Read by the memory backfill (#1086): seen when its session was. */
	backfilled?: boolean,
	/**
	 * Words from a later check-in's note (#1109): the item rests on the
	 * session, but a tool named there was not used in it.
	 */
	fromNote?: boolean
): Promise<{
	entry: LaneItem;
	/** A new item, not a new version of one already kept. */
	fresh: boolean;
} | null> {
	const { sameAs, updates, ...said } = item;
	const seenAt = backfilled ? await saidAt(ctx, sessionId, now) : now;
	// A tool was used in the session they said it helped in (#1079); one
	// named in a check-in's note says nothing of when it was used.
	const usedAt =
		said.type === "tool" && !fromNote
			? ((await ctx.db.get("sessions", sessionId))?.createdAt ?? now)
			: undefined;
	const sighted =
		(await latestItem(ctx, profileId, sameAs)) ??
		(await sameSentence(ctx, profileId, said)) ??
		(await sameMoment(ctx, profileId, said.moment));
	// The same event on another day is a change, not a sighting (#1084), and
	// so is a moment that comes round on another day (#1087).
	const repeated =
		sighted &&
		sameDay(sighted.event, said.event) &&
		sameRound(sighted.moment, said.moment)
			? sighted
			: null;
	// The day the words were said: a moment counts each round once (#1087).
	const day =
		said.moment &&
		(toldOn ??
			(await toldOnOf(
				ctx,
				profileId,
				(await ctx.db.get("sessions", sessionId))?.createdAt ?? now
			)));
	if (repeated) {
		// A moment they forgot stays forgotten through its undo window, however
		// it is worded again; its purge leaves the do-not-record entry (#1080).
		if (repeated.moment && repeated.forgetId !== undefined) {
			return null;
		}
		if (repeated.status !== "declined" && repeated.moment && day) {
			await seeMomentAgain(
				ctx,
				repeated,
				{ ...said, sessionId },
				day,
				now,
				seenAt
			);
		} else if (repeated.status !== "declined") {
			await ctx.db.patch("memory_items", repeated._id, {
				// A tool's weight is what answers earned it (#1079): saying
				// it again doesn't reset it.
				importance:
					repeated.type === "tool"
						? repeated.importance
						: Math.max(repeated.importance, said.importance),
				lastSeenAt: Math.max(repeated.lastSeenAt, seenAt),
				sightings: repeated.sightings + 1,
				...(usedAt !== undefined && repeated.type === "tool"
					? { usedAt: Math.max(repeated.usedAt ?? 0, usedAt) }
					: {}),
				// Said again in this session (#1106): a follow-up about it may
				// ask about it as this session's.
				...(repeated.sessionId === sessionId
					? {}
					: { lastSightedIn: sessionId }),
				// Fresher evidence from the same session: their own words again,
				// or words at last. Another session's repeat is only a sighting:
				// a version stays with the session that said it, and goes with
				// it, never with the one that repeated it (#1082 review).
				...(repeated.sessionId === sessionId &&
				(said.origin === "stated" || repeated.origin === "inferred")
					? { origin: said.origin, quote: said.quote }
					: {}),
			});
		}
		return null;
	}
	const previous = changeOf(
		(await latestItem(ctx, profileId, updates)) ?? sighted,
		said
	);
	if (
		previous?.status === "declined" ||
		(previous && (await saidSince(ctx, previous, seenAt)))
	) {
		return null;
	}
	const id = await ctx.db.insert("memory_items", {
		chainId: previous ? (previous.chainId ?? previous._id) : undefined,
		createdAt: now,
		emotionalProfileId: profileId,
		// A tool's new version keeps what answers earned the old (#1079).
		importance:
			previous?.type === "tool" && said.type === "tool"
				? previous.importance
				: said.importance,
		lastSeenAt: seenAt,
		latest: true,
		origin: said.origin,
		quote: said.quote,
		sessionId,
		sightings: 1,
		source: { kind: "session" },
		status: "suggested",
		text: said.text,
		tool: said.tool,
		type: said.type,
		// A note's new version of a tool keeps when the old one was last used.
		usedAt: usedAt ?? (previous?.type === "tool" ? previous.usedAt : undefined),
		version: previous ? previous.version + 1 : 1,
		// An upcoming event's day, and when it leaves every reader (#1084).
		...(said.event
			? { event: said.event, expiresAt: eventExpiresAt(said.event) }
			: {}),
		// When a moment comes round, and the day it was first seen (#1087).
		...(said.moment && day ? { moment: said.moment, seenOn: [day] } : {}),
	});
	if (previous) {
		// Its check-in stays until it falls due: the sweep sends nothing for a
		// version no longer newest and plans it no next; one given back when
		// the newer one's session is purged is planned again (`restoreNewest`).
		await ctx.db.patch("memory_items", previous._id, { latest: false });
		await deleteItemEntries(ctx, profileId, [previous._id]);
	}
	if (said.event) {
		const session = await ctx.db.get("sessions", sessionId);
		await planCheckIn(
			ctx,
			{
				emotionalProfileId: profileId,
				event: said.event,
				id,
				type: said.type,
			},
			toldOn ?? (await toldOnOf(ctx, profileId, session?.createdAt ?? now)),
			now
		);
	}
	return { entry: { id, ...itemLaneEntry(said) }, fresh: previous === null };
}

/**
 * The item a proposed change may replace (#1082): none when either side is
 * a feeling or a mood, which another session never makes untrue. The change
 * is then kept as an item of its own.
 */
const changeOf = (
	previous: Doc<"memory_items"> | null,
	said: Pick<SavedItem, "text" | "type">
): Doc<"memory_items"> | null =>
	previous && !aboutFeeling(previous.text) && !aboutFeeling(said.text)
		? previous
		: null;

/**
 * Another sighting of an anticipated moment (#1087): a round (week, month,
 * year) not seen before counts, the same round again only refreshes it. Its
 * third round makes it a moment, and plans its event check-in.
 */
async function seeMomentAgain(
	ctx: MutationCtx,
	moment: Doc<"memory_items">,
	said: SavedItem & { sessionId: Id<"sessions"> },
	day: string,
	now: number,
	seenAt: number
): Promise<void> {
	const merged = { ...said.moment, ...moment.moment } as MemoryItemMoment;
	const { counts, seenOn } = seenAgain(merged, moment.seenOn, day);
	const patch = {
		importance: Math.max(moment.importance, said.importance),
		lastSeenAt: Math.max(moment.lastSeenAt, seenAt),
		// Their part of the day, once they name one.
		moment: merged,
		seenOn,
		sightings: moment.sightings + (counts ? 1 : 0),
		// Their words, when the moment had none yet (it stays a guess): only
		// from the session it rests on, which they go with (#1082 review).
		...(moment.quote === undefined &&
		said.quote &&
		moment.sessionId === said.sessionId
			? { quote: said.quote }
			: {}),
	};
	await ctx.db.patch("memory_items", moment._id, patch);
	await planMomentEventCheckIn(ctx, { ...moment, ...patch }, now);
}

/** Whether two moments come round alike: always, for items with none. */
const sameRound = (
	a: MemoryItemMoment | undefined,
	b: MemoryItemMoment | undefined
) => a?.every === b?.every && a?.on === b?.on;

/**
 * A latest anticipated moment of this user that comes round alike (#1087),
 * declined and forgotten ones included: however the model words it again,
 * Sundays are Sundays, and one they turned off stays off.
 */
async function sameMoment(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	moment: MemoryItemMoment | undefined
): Promise<Doc<"memory_items"> | null> {
	if (!moment) {
		return null;
	}
	const moments = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_type_and_latest", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.eq("type", "anticipated_moment")
				.eq("latest", true)
		)
		// Newest first: past the cap it is the old ones that go unsearched.
		.order("desc")
		.take(REPEAT_SEARCH);
	return moments.find((m) => sameRound(m.moment, moment)) ?? null;
}

/** Whether two items fall on the same day: always, for items with none. */
const sameDay = (
	a: MemoryItemEvent | undefined,
	b: MemoryItemEvent | undefined
) => a?.date === b?.date && a?.recurs === b?.recurs;

/** A latest item of this user saying the same, declined ones included. */
async function sameSentence(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	said: Pick<SavedItem, "text" | "type">
): Promise<Doc<"memory_items"> | null> {
	const latest = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_latest", (q) =>
			q.eq("emotionalProfileId", profileId).eq("latest", true)
		)
		// Newest first: past the cap it is the old ones that go unsearched.
		.order("desc")
		.take(REPEAT_SEARCH);
	return (
		latest.find((k) => k.type === said.type && sameWords(k.text, said.text)) ??
		null
	);
}

/**
 * Put an item in the item lane, then check it still belongs: if memory was
 * turned off or the item purged while it was embedded, its entry goes again.
 * An embed that fails leaves the item out of the lane, never out of memory:
 * it returns false, and the caller tries it again later (`retryEmbedding`).
 */
async function embedItem(
	ctx: Parameters<typeof recordEmbedding>[0],
	profileId: Id<"emotional_profiles">,
	generation: number,
	item: {
		id: Id<"memory_items">;
		importance: number;
		label?: string;
		text: string;
	},
	feature: MemoryCostFeature = "memory_items"
): Promise<boolean> {
	try {
		// Read before the embed: the ledger keeps a call after a wipe by it.
		const startedAt = Date.now();
		const entry = await rag.add(ctx, {
			// All three declared filters are required on every add (see rag.ts).
			filterValues: [
				{ name: "primaryEmotion", value: NO_PRIMARY_EMOTION },
				{ name: "granularLabel", value: item.label ?? NO_GRANULAR_LABEL },
				{ name: "status", value: ITEM_STATUS },
			],
			importance: item.importance,
			key: itemKey(item.id),
			namespace: profileId,
			text: item.text,
		});
		await recordEmbedding(ctx, {
			eventKey: `item:${entry.entryId}`,
			feature,
			profileId,
			startedAt,
			tokens: entry.usage.tokens,
		});
		const belongs = await ctx.runQuery(internal.memory.items.itemBelongs, {
			generation,
			id: item.id,
			profileId,
		});
		if (!belongs) {
			await ctx.runMutation(internal.memory.items.dropItemEntry, {
				id: item.id,
				profileId,
			});
		}
		return true;
	} catch (error) {
		console.error("[memoryItems] embedding an item failed", {
			id: item.id,
			message: error instanceof Error ? error.message : String(error),
		});
		return false;
	}
}

/**
 * How long after a failed embed each further try is made: past the last, the
 * item stays out of the lane (recall misses it; every other reader has it).
 */
const EMBED_RETRY_MS = [60_000, 10 * 60_000, 60 * 60_000];

/** Try these items' embeds again later, unless every try is spent. */
async function retryEmbedding(
	ctx: Pick<ActionCtx, "scheduler">,
	failed: {
		/** How many retries were already made. */
		attempt: number;
		feature?: MemoryCostFeature;
		generation: number;
		items: {
			id: Id<"memory_items">;
			importance: number;
			label?: string;
			text: string;
		}[];
		profileId: Id<"emotional_profiles">;
	}
): Promise<void> {
	if (failed.items.length === 0) {
		return;
	}
	const delay = EMBED_RETRY_MS[failed.attempt];
	if (delay === undefined) {
		console.error("[memoryItems] gave up embedding items", {
			ids: failed.items.map((i) => i.id),
		});
		return;
	}
	await ctx.scheduler.runAfter(delay, internal.memory.items.embedItems, {
		attempt: failed.attempt + 1,
		...(failed.feature ? { feature: failed.feature } : {}),
		generation: failed.generation,
		// Only what the lane takes: a saved item carries more.
		items: failed.items.map(({ id, importance, label, text }) => ({
			id,
			importance,
			text,
			...(label === undefined ? {} : { label }),
		})),
		profileId: failed.profileId,
	});
}

/** Whether an item just embedded still belongs in the lane. */
export const itemBelongs = internalQuery({
	args: {
		generation: v.number(),
		id: v.id("memory_items"),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { generation, id, profileId }) =>
		(await memoryUnchanged(ctx, profileId, generation)) &&
		(await latestItem(ctx, profileId, id)) !== null,
	returns: v.boolean(),
});

// ---------------------------------------------------------------
// Corrections by talking (#1082)
// ---------------------------------------------------------------

/** Items shown to the correction call, newest first. */
const CORRECTABLE_ITEMS = 40;

/**
 * What reading a user's words for corrections needs, through the gate: the
 * items this reader may see that a correction may change, the do-not-record
 * list and the generation it was read under. Null with memory off, or with
 * nothing to correct.
 */
export const correctionInput = internalQuery({
	args: {
		// When the caller read the clock: a query can't (lib/queryClock.ts).
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
		reader: memoryReaderValidator,
	},
	handler: async (ctx, { now, profileId, reader }) => {
		const access = await memoryAccess(ctx, profileId, reader);
		const items = (await rememberedItems(ctx, access, clientNow(now)))
			.filter((i) => isCorrectable(i))
			.slice(0, CORRECTABLE_ITEMS);
		if (items.length === 0) {
			return null;
		}
		const doNotRecord = await doNotRecordOf(ctx, profileId);
		// The read is tiered: Plus's words always, a free user's on a cue.
		const profile = await ctx.db.get("emotional_profiles", profileId);
		return {
			// A forgotten item's sentence is matched too, as in extraction.
			doNotRecord: doNotRecord.flatMap(wordsToBlock),
			generation: access.generation,
			items: items.map((i) => ({
				id: i.id,
				importance: i.importance,
				text: i.text,
				type: i.type,
			})),
			plus: profile ? await hasPremium(ctx, profile) : false,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			doNotRecord: v.array(v.string()),
			generation: v.number(),
			items: v.array(
				v.object({
					id: v.id("memory_items"),
					importance: v.number(),
					text: v.string(),
					type: memoryItemTypeValidator,
				})
			),
			/** Whether they have Xolace Plus (`hasPremium`). */
			plus: v.boolean(),
		})
	),
});

/**
 * Keep what the user corrected, if memory is still as it was read: each item
 * gets a new version in their words (stated, confirmed: they said it), the
 * old one is no longer the newest and leaves the item lane, and the new one
 * is embedded. An item no longer the newest, declined or already saying the
 * same is left alone. Returns what changed.
 */
export const applyCorrections = internalMutation({
	args: {
		corrections: v.array(
			v.object({
				id: v.id("memory_items"),
				quote: v.string(),
				text: v.string(),
			})
		),
		generation: v.number(),
		profileId: v.id("emotional_profiles"),
		/** When the words were read (absent from a call made before it). */
		readAt: v.optional(v.number()),
		sessionId: v.id("sessions"),
	},
	handler: async (
		ctx,
		{ corrections, generation, profileId, readAt, sessionId }
	) => {
		if (
			!(await memoryUnchanged(ctx, profileId, generation)) ||
			(await beingErased(ctx, profileId, readAt)) ||
			!(await stillTeaches(ctx, profileId, sessionId))
		) {
			return [];
		}
		// What they forgot while the model read is refused here too (#1081).
		const blocked = await blockedNow(ctx, profileId, corrections);
		const { changed, toEmbed } = await correctItems(
			ctx,
			profileId,
			sessionId,
			corrections.filter((c) => !onDoNotRecord(c, blocked)),
			Date.now()
		);
		if (toEmbed.length > 0) {
			await ctx.scheduler.runAfter(0, internal.memory.items.embedItems, {
				generation,
				items: toEmbed,
				profileId,
			});
		}
		if (changed.length > 0) {
			await queueProfileBuild(ctx, profileId);
		}
		return changed;
	},
	returns: v.array(
		v.object({ id: v.id("memory_items"), now: v.string(), was: v.string() })
	),
});

/**
 * A correction, naming the item it changes: from a session, with the quote
 * it rests on, or from the What Xolace remembers screen, without (#1080).
 */
interface ItemCorrection {
	id: Id<"memory_items">;
	quote?: string;
	text: string;
}

/**
 * Keep corrections as new versions of the items they name (#1082): stated
 * and confirmed, in their words, the old version out of every reader and the
 * item lane. Skips an item no longer latest, declined, forgotten, or already
 * saying it. Returns what changed and what to embed. The caller checked the
 * generation. Without a session the new version rests on the user (#1080).
 */
async function correctItems(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions"> | undefined,
	corrections: ItemCorrection[],
	now: number,
	/** When the words were said, for the memory backfill's sessions (#1086). */
	seenAt: number = now
): Promise<{
	changed: { id: Id<"memory_items">; was: string; now: string }[];
	toEmbed: { id: Id<"memory_items">; importance: number; text: string }[];
}> {
	const changed: { id: Id<"memory_items">; was: string; now: string }[] = [];
	const toEmbed: {
		id: Id<"memory_items">;
		importance: number;
		text: string;
	}[] = [];
	for (const correction of corrections) {
		const previous = await latestItem(ctx, profileId, correction.id);
		if (
			!previous ||
			previous.status === "declined" ||
			sameWords(previous.text, correction.text) ||
			(await saidSince(ctx, previous, seenAt))
		) {
			continue;
		}
		const id = await ctx.db.insert("memory_items", {
			chainId: previous.chainId ?? previous._id,
			createdAt: now,
			emotionalProfileId: profileId,
			importance: previous.importance,
			lastSeenAt: seenAt,
			latest: true,
			origin: "stated",
			quote: correction.quote,
			sessionId,
			sightings: 1,
			source: sessionId ? { kind: "session" } : { kind: "user" },
			status: "confirmed",
			text: correction.text,
			type: previous.type,
			version: previous.version + 1,
		});
		await ctx.db.patch("memory_items", previous._id, { latest: false });
		await deleteItemEntries(ctx, profileId, [previous._id]);
		changed.push({
			id: previous._id,
			now: correction.text,
			was: previous.text,
		});
		toEmbed.push({
			id,
			importance: previous.importance,
			text: correction.text,
		});
	}
	return { changed, toEmbed };
}

/**
 * Keep a correction the user made on the What Xolace remembers screen
 * (#1080): the same new version a correction by talking makes, resting on
 * them rather than a session. The caller checked the item is in reach and
 * the words are ones memory may keep. Returns whether anything changed.
 */
export async function correctOnScreen(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	generation: number,
	correction: { id: Id<"memory_items">; text: string }
): Promise<boolean> {
	const { changed, toEmbed } = await correctItems(
		ctx,
		profileId,
		undefined,
		[correction],
		Date.now()
	);
	if (toEmbed.length > 0) {
		await ctx.scheduler.runAfter(0, internal.memory.items.embedItems, {
			generation,
			items: toEmbed,
			profileId,
		});
	}
	if (changed.length > 0) {
		await queueProfileBuild(ctx, profileId);
	}
	return changed.length > 0;
}

/**
 * Move an upcoming event to another day (#1111, "It got moved" on its
 * follow-up): a new version, as a correction from the screen makes, resting
 * on them (source `user`, confirmed) and on no session, without the quote
 * an earlier version rests on. Its words say the day it moved to
 * (`movedEventText`) and are held to the extraction policy against their
 * whole Never learn list. The old version's event check-ins go; the new
 * one's are planned for its day. The caller checked the item is the newest
 * version in reach, and a one-off event. Returns the new version's id, or
 * null when memory may not keep it.
 */
export async function moveEventOnScreen(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	generation: number,
	previous: Doc<"memory_items">,
	date: string
): Promise<Id<"memory_items"> | null> {
	if (!(previous.type === "upcoming_event" && previous.event)) {
		return null;
	}
	const event = { ...previous.event, date };
	const text = movedEventText(previous.text, date);
	const never = await doNotRecordOf(ctx, profileId);
	// The policy reads their saying it; the day they picked is that saying.
	const [admitted] = admitItems(
		[
			{
				event,
				importance: previous.importance,
				origin: "stated",
				quote: text,
				text,
				type: "upcoming_event",
			},
		],
		{ crisis: false, peopleOnly: false, text },
		never.flatMap(wordsToBlock)
	);
	if (!admitted) {
		return null;
	}
	const now = Date.now();
	const id = await ctx.db.insert("memory_items", {
		chainId: previous.chainId ?? previous._id,
		createdAt: now,
		emotionalProfileId: profileId,
		event,
		expiresAt: eventExpiresAt(event),
		importance: previous.importance,
		lastSeenAt: now,
		latest: true,
		origin: "stated",
		sightings: 1,
		source: { kind: "user" },
		status: "confirmed",
		text,
		type: "upcoming_event",
		version: previous.version + 1,
	});
	await ctx.db.patch("memory_items", previous._id, { latest: false });
	await deleteItemEntries(ctx, profileId, [previous._id]);
	// The old day's event check-ins would send nothing (no longer newest);
	// they go now, and the new day's are planned as if told today.
	await deleteCheckIns(ctx, [previous._id]);
	await planCheckIn(
		ctx,
		{ emotionalProfileId: profileId, event, id, type: "upcoming_event" },
		await toldOnOf(ctx, profileId, now),
		now
	);
	await ctx.scheduler.runAfter(0, internal.memory.items.embedItems, {
		generation,
		items: [{ id, importance: previous.importance, text }],
		profileId,
	});
	await queueProfileBuild(ctx, profileId);
	return id;
}

/**
 * Put items in the item lane: a correction's new version, a restored one, or
 * one whose embed failed, tried again a bounded number of times.
 */
export const embedItems = internalAction({
	args: {
		/** Which retry this is (absent on a first try). */
		attempt: v.optional(v.number()),
		/** The cost feature a retried embed records as. */
		feature: v.optional(memoryCostFeatureValidator),
		generation: v.number(),
		items: v.array(
			v.object({
				id: v.id("memory_items"),
				importance: v.number(),
				/** A tool's lane label (`itemLaneEntry`): what tool recall finds. */
				label: v.optional(v.string()),
				text: v.string(),
			})
		),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (
		ctx,
		{ attempt = 0, feature, generation, items, profileId }
	) => {
		const failed: typeof items = [];
		for (const item of items) {
			// Gone since it was scheduled (memory off, a purge): its words are
			// never sent to be embedded again.
			const belongs = await ctx.runQuery(internal.memory.items.itemBelongs, {
				generation,
				id: item.id,
				profileId,
			});
			if (!belongs) {
				continue;
			}
			if (!(await embedItem(ctx, profileId, generation, item, feature))) {
				failed.push(item);
			}
		}
		await retryEmbedding(ctx, {
			attempt,
			feature,
			generation,
			items: failed,
			profileId,
		});
		return null;
	},
	returns: v.null(),
});

// ---------------------------------------------------------------
// Purges
// ---------------------------------------------------------------

/** Drop one item's lane entry: it was purged while it was embedded. */
export const dropItemEntry = internalMutation({
	args: {
		id: v.id("memory_items"),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { id, profileId }) => {
		await deleteItemEntries(ctx, profileId, [id]);
		return null;
	},
	returns: v.null(),
});

/** Drop the lane entries of these items. */
async function deleteItemEntries(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	ids: Id<"memory_items">[]
): Promise<void> {
	if (ids.length === 0) {
		return;
	}
	const namespace = await rag.getNamespace(ctx, { namespace: profileId });
	if (!namespace) {
		return;
	}
	for (const id of ids) {
		await rag.deleteByKeyAsync(ctx, {
			key: itemKey(id),
			namespaceId: namespace.namespaceId,
		});
	}
}

/**
 * Everything memory items keep about these sessions: the items resting on
 * them (each version, with its lane entry), their place in the queue and
 * their read marks. Called by `purgeSessions`, in the transaction that
 * deletes the sessions.
 */
export async function purgeSessionItems(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionIds: Id<"sessions">[]
): Promise<void> {
	// Chains that lost their newest version, given back the newest one left.
	const lostNewest: Id<"memory_items">[] = [];
	for (const sessionId of sessionIds) {
		lostNewest.push(...(await deleteSessionItems(ctx, profileId, sessionId)));
		for (const table of [
			"memory_item_queue",
			"memory_item_extractions",
		] as const) {
			const rows = await ctx.db
				.query(table)
				.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
				.collect();
			for (const row of rows) {
				await ctx.db.delete(table, row._id);
			}
		}
	}
	await restoreNewest(ctx, profileId, [...new Set(lostNewest)]);
}

/**
 * Delete the items resting on a session, with their lane entries. Returns
 * the chains whose newest version went with them.
 */
async function deleteSessionItems(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">
): Promise<Id<"memory_items">[]> {
	const items = await ctx.db
		.query("memory_items")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
		.collect();
	await deleteItemEntries(
		ctx,
		profileId,
		items.map((i) => i._id)
	);
	// No memory profile line outlives its evidence (#1083), nor a check-in
	// its event (#1084).
	await dropLinesCiting(
		ctx,
		profileId,
		items.map((i) => i._id)
	);
	await deleteCheckIns(
		ctx,
		items.map((i) => i._id)
	);
	const lostNewest: Id<"memory_items">[] = [];
	for (const item of items) {
		await ctx.db.delete("memory_items", item._id);
		if (item.latest && item.chainId) {
			lostNewest.push(item.chainId);
		}
	}
	return lostNewest;
}

/**
 * Give each of these chains its newest version left (#1082): a purged
 * session that held a chain's newest version (a correction, a change) leaves
 * the one before it as what readers see, back in the item lane.
 */
async function restoreNewest(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	chainIds: Id<"memory_items">[]
): Promise<void> {
	if (chainIds.length === 0 || (await beingErased(ctx, profileId))) {
		return;
	}
	const toEmbed: {
		id: Id<"memory_items">;
		importance: number;
		label?: string;
		text: string;
	}[] = [];
	for (const chainId of chainIds) {
		const root = await ctx.db.get("memory_items", chainId);
		const laterVersions = await ctx.db
			.query("memory_items")
			.withIndex("by_chainId", (q) => q.eq("chainId", chainId))
			.collect();
		const versions = [...(root ? [root] : []), ...laterVersions].filter(
			(i) => i.emotionalProfileId === profileId
		);
		if (versions.length === 0 || versions.some((i) => i.latest)) {
			continue;
		}
		const newest = versions.reduce((a, b) => (b.version > a.version ? b : a));
		await ctx.db.patch("memory_items", newest._id, { latest: true });
		// Its event has its day again: the sweep planned none while a newer
		// version stood in front of it.
		if (newest.event) {
			const now = Date.now();
			// Told on the day its own words were said, never today: a check-in
			// due today still goes, and a yearly one keeps this year's.
			const session = newest.sessionId
				? await ctx.db.get("sessions", newest.sessionId)
				: null;
			await planCheckIn(
				ctx,
				{
					emotionalProfileId: profileId,
					event: newest.event,
					id: newest._id,
					type: newest.type,
				},
				await toldOnOf(ctx, profileId, session?.createdAt ?? newest.createdAt),
				now
			);
		}
		// A forgotten chain stays out of the lane until it is undone (#1080).
		if (newest.status !== "declined" && newest.forgetId === undefined) {
			// As extraction put it there: a tool under its label, with when to use it.
			toEmbed.push({ id: newest._id, ...itemLaneEntry(newest) });
		}
	}
	const setting = await memorySetting(ctx, profileId);
	if (toEmbed.length > 0 && setting.personalMemory) {
		await ctx.scheduler.runAfter(0, internal.memory.items.embedItems, {
			generation: setting.generation,
			items: toEmbed,
			profileId,
		});
	}
}

/**
 * Whether a data wipe or account deletion is taking this user's memory: a
 * purge then gives nothing back, since all of it goes, page by page. With
 * `since`, also a wipe started after that time, even one already finished:
 * what was read before it is gone (the cost ledger's signals).
 */
export async function beingErased(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since?: number
): Promise<boolean> {
	const profile = await ctx.db.get("emotional_profiles", profileId);
	if (
		!profile ||
		profile.dataWipeInProgress === true ||
		(since !== undefined &&
			profile.erasedAt !== undefined &&
			profile.erasedAt >= since)
	) {
		return true;
	}
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.first();
	return user?.accountStatus === "purging";
}

/**
 * One page of a user's memory items, queue and read marks, deleted with the
 * items' lane entries; with `doNotRecord`, their do-not-record list too.
 * Returns whether anything is left. Memory off drains without the list (they
 * asked memory to forget it, so it must stay forgotten); the data wipe and
 * account deletion drain it all.
 */
export async function drainMemoryItemsPage(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	options: { doNotRecord: boolean }
): Promise<boolean> {
	const items = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_latest", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(PURGE_PAGE);
	await deleteItemEntries(
		ctx,
		profileId,
		items.map((i) => i._id)
	);
	for (const item of items) {
		await ctx.db.delete("memory_items", item._id);
	}
	let full = items.length === PURGE_PAGE;
	for (const table of [
		"memory_item_queue",
		"memory_item_extractions",
		// What tools earned (#1079), whatever their source.
		"memory_outcome_events",
		// Event check-ins waiting for their day (#1084).
		"event_check_ins",
		...(options.doNotRecord ? (["memory_do_not_record"] as const) : []),
	] as const) {
		const rows = await ctx.db
			.query(table)
			.withIndex("by_emotionalProfileId", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.take(PURGE_PAGE);
		for (const row of rows) {
			await ctx.db.delete(table, row._id);
		}
		full ||= rows.length === PURGE_PAGE;
	}
	// Forgets waiting out their undo window (#1080): their items went above,
	// and a workflow left running finds nothing to purge.
	const forgets = await ctx.db
		.query("memory_forgets")
		.withIndex("by_emotionalProfileId_and_purgeAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(PURGE_PAGE);
	for (const forget of forgets) {
		await ctx.db.delete("memory_forgets", forget._id);
	}
	return full || forgets.length === PURGE_PAGE;
}

/**
 * One page of everything memory items keep about a user, their
 * do-not-record list included: a step of the data wipe and account deletion.
 * Returns whether anything is left.
 */
export const drainMemoryItems = (
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> =>
	drainMemoryItemsPage(ctx, profileId, { doNotRecord: true });

/**
 * Drop every memory item of a user once memory is turned off, a page at a
 * time, keeping the do-not-record list.
 */
export const dropItemsForMemoryOff = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		if (
			await drainMemoryItemsPage(ctx, emotionalProfileId, {
				doNotRecord: false,
			})
		) {
			await ctx.scheduler.runAfter(
				0,
				internal.memory.items.dropItemsForMemoryOff,
				{ emotionalProfileId }
			);
		}
		return null;
	},
	returns: v.null(),
});
