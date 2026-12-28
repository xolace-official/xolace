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
import { forgetBackOffs } from "../kits/experimentCard";
import { copyOfTool, makersItem } from "../kits/installItems";
import { ownToolsGone } from "../kits/ownTools";
import { hasPremium } from "../lib/premium";
import { clientNow, queryNowArg } from "../lib/queryClock";
import {
	ITEM_STATUS,
	KIT_TOOL_LABEL,
	KIT_TOOL_STATUS,
	NO_GRANULAR_LABEL,
	NO_PRIMARY_EMOTION,
	rag,
} from "../rag";
import { type Opening, openingValidator } from "../sessions/opening";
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
	type MemoryItemTool,
	memoryItemEventValidator,
	memoryItemMomentValidator,
	memoryItemOriginValidator,
	memoryItemStatusValidator,
	memoryItemToolValidator,
	memoryItemTypeValidator,
} from "./itemValidators";
import { isKitTool, kitSourceOf } from "./kitTools";
import { seenAgain } from "./momentPolicy";
import { memoryPool } from "./pools";
import { dropLinesCiting, queueProfileBuild } from "./profileStore";
import { extractionOf, teaches, UNSCREENED_STATES } from "./readMarks";
import { KIT_TOOL_WEIGHT } from "./toolOutcomes";
import {
	itemLaneEntry,
	purgeItemOutcomes,
	queueKitToolLane,
	TOOL_LANE_IMPORTANCE,
} from "./tools";

const WORKER = "memoryItems";

export const EXTRACTION_DEBOUNCE_MS = 60_000;

const QUEUE_BATCH = 100;

export const SESSIONS_PER_CALL = 8;

const MAX_SESSION_CHARS = 6000;

const RETRY_ROUNDS_MS = [30 * 60_000, 2 * 3_600_000, 8 * 3_600_000];

const KNOWN_ITEMS = 60;

const REPEAT_SEARCH = KNOWN_ITEMS * 4;

const PURGE_PAGE = 100;

export const itemKey = (id: Id<"memory_items">) => `${ITEM_KEY_PREFIX}${id}`;

function screenedThrough(session: Doc<"sessions">): number | undefined {
	return session.talkFromSeq !== undefined &&
		UNSCREENED_STATES.has(session.state)
		? session.talkFromSeq - 1
		: undefined;
}

async function stillTeaches(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions"> | undefined
): Promise<boolean> {
	// Words told on a follow-up card with no session: its caller rechecks the
	// card and erasure, and there is no session to lose.
	if (sessionId === undefined) {
		return true;
	}
	const session = await ctx.db.get("sessions", sessionId);
	return Boolean(
		session && session.emotionalProfileId === profileId && teaches(session)
	);
}

export const enqueueExtraction = internalMutation({
	args: {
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

export const claimExtractions = internalMutation({
	args: queued.vMutationArgs,
	handler: async (ctx, { rows }) => {
		const byUser = new Map<
			string,
			{
				backfill: boolean;
				profileId: Id<"emotional_profiles">;
				sessionIds: Id<"sessions">[];
			}
		>();
		for (const row of rows) {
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

const extractionRunValidator = v.object({
	backfill: v.optional(v.boolean()),
	profileId: v.id("emotional_profiles"),
	round: v.number(),
	sessionIds: v.array(v.id("sessions")),
});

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

/**
 * Whether extraction may read the opening. A line is words from another session,
 * so only when that session is one extraction reads in full: not a crisis, a
 * discarded one, one from before memory was resumed or one kept private. `ref`
 * is the app's word, so a source that is missing, someone else's, or not a
 * session at all (a quote reply) counts as no.
 */
async function openingToRead(
	ctx: QueryCtx,
	{ emotionalProfileId, opening }: Doc<"sessions">,
	since: number
): Promise<boolean> {
	if (opening?.kind !== "line") {
		return opening !== undefined;
	}
	const id =
		opening.source === "past_moment" && opening.ref
			? ctx.db.normalizeId("sessions", opening.ref)
			: null;
	const source = id && (await ctx.db.get("sessions", id));
	return Boolean(
		source &&
			source.emotionalProfileId === emotionalProfileId &&
			teaches(source) &&
			source.createdAt >= since &&
			!UNSCREENED_STATES.has(source.state) &&
			!keepsWordsPrivate(source.entryType, source.safeguardLevel)
	);
}

async function sessionWords(
	ctx: QueryCtx,
	session: Doc<"sessions">,
	from: number | undefined,
	timezone: string | undefined,
	since: number
): Promise<{
	text: string;
	throughSeq?: number;
	more: boolean;
	day: string;
	opening?: Opening;
}> {
	if (session.entryType !== "talk") {
		return {
			day: calendarDay(session.createdAt, timezone),
			more: false,
			...((await openingToRead(ctx, session, since))
				? { opening: session.opening }
				: {}),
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
	const lines: string[] = [];
	let size = 0;
	let throughSeq: number | undefined;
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
	day: v.optional(v.string()),
	markedAt: v.optional(v.number()),
	more: v.boolean(),
	opening: v.optional(openingValidator),
	peopleOnly: v.boolean(),
	sessionId: v.id("sessions"),
	talk: v.optional(v.boolean()),
	text: v.string(),
	throughSeq: v.optional(v.number()),
});

const knownItemValidator = v.object({
	event: v.optional(memoryItemEventValidator),
	id: v.id("memory_items"),
	importance: v.optional(v.number()),
	moment: v.optional(memoryItemMomentValidator),
	origin: memoryItemOriginValidator,
	status: memoryItemStatusValidator,
	text: v.string(),
	type: memoryItemTypeValidator,
});

export const extractionContextFields = {
	doNotRecord: v.array(v.string()),
	doNotRecordHint: v.array(v.string()),
	known: v.array(knownItemValidator),
};

export const extractionInput = internalQuery({
	args: {
		now: queryNowArg,
		profileId: v.id("emotional_profiles"),
		sessionIds: v.array(v.id("sessions")),
	},
	handler: async (ctx, { now, profileId, sessionIds }) => {
		const setting = await memorySetting(ctx, profileId);
		if (!setting.personalMemory) {
			return null;
		}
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
				timezone,
				setting.since
			);
			sessions.push({
				...words,
				...(done ? { markedAt: done.extractedAt } : {}),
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
		.withIndex("by_emotionalProfileId_and_fromKit_and_latest", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.eq("fromKit", undefined)
				.eq("latest", true)
		)
		.order("desc")
		.take(KNOWN_ITEMS);
	const doNotRecord = await doNotRecordOf(ctx, profileId);
	return {
		doNotRecord: doNotRecord.flatMap(wordsToBlock),
		doNotRecordHint: doNotRecord
			.slice(-DO_NOT_RECORD_HINT)
			.reverse()
			.flatMap(wordsToBlock),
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

export const extractForUser = internalAction({
	args: {
		backfill: v.optional(v.boolean()),
		profileId: v.id("emotional_profiles"),
		sessionIds: v.array(v.id("sessions")),
	},
	handler: async (ctx, { backfill, profileId, sessionIds }) => {
		const more = await extractSessions(ctx, profileId, sessionIds, {
			backfill,
		});
		await queueNextParts(ctx, more, backfill);
		return null;
	},
	returns: v.null(),
});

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

export async function extractSessions(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	sessionIds: Id<"sessions">[],
	opts: {
		backfill?: boolean;
	} = {}
): Promise<Id<"sessions">[]> {
	const feature: MemoryCostFeature = opts.backfill
		? "backfill"
		: "memory_items";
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

export async function embedKept(
	ctx: ActionCtx,
	profileId: Id<"emotional_profiles">,
	generation: number,
	saved: LaneItem[],
	feature: MemoryCostFeature
): Promise<void> {
	const failed: LaneItem[] = [];
	for (const item of saved) {
		if (
			!(await embedItem(
				ctx,
				profileId,
				item,
				ownLane(ctx, profileId, generation, item),
				feature
			))
		) {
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

export interface LaneItem {
	id: Id<"memory_items">;
	importance: number;
	label?: string;
	text: string;
}

export const laneItemsValidator = v.array(
	v.object({
		id: v.id("memory_items"),
		importance: v.number(),
		label: v.optional(v.string()),
		text: v.string(),
	})
);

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

// A follow-up card's told words may rest on no session (`SessionId` undefined).
export interface Proposal<
	SessionId extends Id<"sessions"> | undefined = Id<"sessions">,
> {
	corrections: {
		sessionId: SessionId;
		id: Id<"memory_items">;
		quote: string;
		text: string;
	}[];
	items: { sessionId: SessionId; item: SavedItem; day?: string }[];
}

const DEFAULT_CORRECTED_IMPORTANCE = 0.6;

export async function propose<
	SessionId extends Id<"sessions"> | undefined = Id<"sessions">,
>(
	ctx: Parameters<typeof recordAnthropicCall>[0],
	profileId: Id<"emotional_profiles">,
	feature: MemoryCostFeature,
	input: {
		sessions: (ExtractionSession & {
			sessionId: SessionId;
			talk?: boolean;
		})[];
		known: Infer<typeof knownItemValidator>[];
		doNotRecord: string[];
		doNotRecordHint: string[];
	},
	opts: { roomy?: boolean } = {}
): Promise<Proposal<SessionId> | null> {
	const refs = input.known.map((_, i) => `i${i + 1}`);
	const idOf = new Map(refs.map((ref, i) => [ref, input.known[i]?.id]));
	const prompt = buildExtractionPrompt({
		doNotRecord: input.doNotRecordHint,
		known: input.known.map((k, i) => ({ ...k, ref: refs[i] ?? "" })),
		sessions: input.sessions,
	});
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
	if (!isExtractionReply(raw)) {
		throw new Error("Memory extraction: the reply was not a whole answer");
	}
	const parsed = parseExtractionReply(raw, {
		refs,
		sessions: input.sessions.length,
	});
	const correctedIds = new Set<Id<"memory_items">>();
	const corrections = parseExtractionCorrections(raw, {
		refs,
		sessions: input.sessions.length,
	}).flatMap((c) => {
		const known = input.known[refs.indexOf(c.ref)];
		const session = input.sessions[c.session - 1];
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

const sameWords = (a: string, b: string) => plainWords(a) === plainWords(b);

async function blockedNow(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	toSave: unknown[]
): Promise<string[]> {
	return toSave.length > 0
		? (await doNotRecordOf(ctx, profileId)).flatMap(wordsToBlock)
		: [];
}

export const saveItems = internalMutation({
	args: {
		backfill: v.optional(v.boolean()),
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
				day: v.optional(v.string()),
				item: savedItemValidator,
				sessionId: v.id("sessions"),
			})
		),
		marks: v.array(
			v.object({
				markedAt: v.optional(v.number()),
				sessionId: v.id("sessions"),
				throughSeq: v.optional(v.number()),
			})
		),
		profileId: v.id("emotional_profiles"),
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
		const blocked = await blockedNow(ctx, profileId, [
			...items,
			...(corrections ?? []),
		]);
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
		if (fresh.length > 0 || toEmbed.length > 0) {
			await queueProfileBuild(ctx, profileId, { backfill });
		}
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

export async function keepToldWords(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions"> | undefined,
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

async function latestItem(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	id: Id<"memory_items"> | undefined
): Promise<Doc<"memory_items"> | null> {
	const item = id ? await ctx.db.get("memory_items", id) : null;
	return item?.latest &&
		item.emotionalProfileId === profileId &&
		item.forgetId === undefined
		? item
		: null;
}

/** Extraction never merges into or versions a kit tool (`./kitTools`). */
async function ownLatestItem(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	id: Id<"memory_items"> | undefined
): Promise<Doc<"memory_items"> | null> {
	const item = await latestItem(ctx, profileId, id);
	return item && !isKitTool(item) ? item : null;
}

const sessionCreatedAt = async (
	ctx: QueryCtx,
	sessionId: Id<"sessions"> | undefined
): Promise<number | undefined> =>
	sessionId === undefined
		? undefined
		: (await ctx.db.get("sessions", sessionId))?.createdAt;

const saidAt = async (
	ctx: QueryCtx,
	sessionId: Id<"sessions"> | undefined,
	now: number
): Promise<number> =>
	Math.min(now, (await sessionCreatedAt(ctx, sessionId)) ?? now);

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
	sessionId: Id<"sessions"> | undefined,
	item: SavedItem,
	now: number,
	toldOn?: string,
	backfilled?: boolean,
	fromNote?: boolean
): Promise<{
	entry: LaneItem;
	fresh: boolean;
} | null> {
	const { sameAs, updates, ...said } = item;
	const seenAt = backfilled ? await saidAt(ctx, sessionId, now) : now;
	const usedAt =
		said.type === "tool" && !fromNote
			? ((await sessionCreatedAt(ctx, sessionId)) ?? now)
			: undefined;
	const sighted =
		(await ownLatestItem(ctx, profileId, sameAs)) ??
		(await sameSentence(ctx, profileId, said)) ??
		(await sameMoment(ctx, profileId, said.moment));
	const repeated =
		sighted &&
		sameDay(sighted.event, said.event) &&
		sameRound(sighted.moment, said.moment)
			? sighted
			: null;
	const day =
		said.moment &&
		(toldOn ??
			(await toldOnOf(
				ctx,
				profileId,
				(await sessionCreatedAt(ctx, sessionId)) ?? now
			)));
	// Two sightings with no session are not one session's.
	const sameSession =
		sessionId !== undefined && repeated?.sessionId === sessionId;
	if (repeated) {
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
				importance:
					repeated.type === "tool"
						? repeated.importance
						: Math.max(repeated.importance, said.importance),
				lastSeenAt: Math.max(repeated.lastSeenAt, seenAt),
				sightings: repeated.sightings + 1,
				...(usedAt !== undefined && repeated.type === "tool"
					? { usedAt: Math.max(repeated.usedAt ?? 0, usedAt) }
					: {}),
				...(sameSession || sessionId === undefined
					? {}
					: { lastSightedIn: sessionId }),
				...(sameSession &&
				(said.origin === "stated" || repeated.origin === "inferred")
					? { origin: said.origin, quote: said.quote }
					: {}),
			});
		}
		return null;
	}
	const previous = changeOf(
		(await ownLatestItem(ctx, profileId, updates)) ?? sighted,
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
		source: sessionId ? { kind: "session" } : { kind: "user" },
		status: "suggested",
		text: said.text,
		tool: said.tool,
		type: said.type,
		usedAt: usedAt ?? (previous?.type === "tool" ? previous.usedAt : undefined),
		version: previous ? previous.version + 1 : 1,
		...(said.event
			? { event: said.event, expiresAt: eventExpiresAt(said.event) }
			: {}),
		...(said.moment && day ? { moment: said.moment, seenOn: [day] } : {}),
	});
	if (previous) {
		await ctx.db.patch("memory_items", previous._id, { latest: false });
		await deleteItemEntries(ctx, profileId, [previous._id]);
	}
	if (said.event) {
		const createdAt = await sessionCreatedAt(ctx, sessionId);
		await planCheckIn(
			ctx,
			{
				emotionalProfileId: profileId,
				event: said.event,
				id,
				type: said.type,
			},
			toldOn ?? (await toldOnOf(ctx, profileId, createdAt ?? now)),
			now
		);
	}
	return { entry: { id, ...itemLaneEntry(said) }, fresh: previous === null };
}

const changeOf = (
	previous: Doc<"memory_items"> | null,
	said: Pick<SavedItem, "text" | "type">
): Doc<"memory_items"> | null =>
	previous && !aboutFeeling(previous.text) && !aboutFeeling(said.text)
		? previous
		: null;

async function seeMomentAgain(
	ctx: MutationCtx,
	moment: Doc<"memory_items">,
	said: SavedItem & { sessionId: Id<"sessions"> | undefined },
	day: string,
	now: number,
	seenAt: number
): Promise<void> {
	const merged = { ...said.moment, ...moment.moment } as MemoryItemMoment;
	const { counts, seenOn } = seenAgain(merged, moment.seenOn, day);
	const patch = {
		importance: Math.max(moment.importance, said.importance),
		lastSeenAt: Math.max(moment.lastSeenAt, seenAt),
		moment: merged,
		seenOn,
		sightings: moment.sightings + (counts ? 1 : 0),
		...(moment.quote === undefined &&
		said.quote &&
		said.sessionId !== undefined &&
		moment.sessionId === said.sessionId
			? { quote: said.quote }
			: {}),
	};
	await ctx.db.patch("memory_items", moment._id, patch);
	await planMomentEventCheckIn(ctx, { ...moment, ...patch }, now);
}

const sameRound = (
	a: MemoryItemMoment | undefined,
	b: MemoryItemMoment | undefined
) => a?.every === b?.every && a?.on === b?.on;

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
		.order("desc")
		.take(REPEAT_SEARCH);
	return moments.find((m) => sameRound(m.moment, moment)) ?? null;
}

const sameDay = (
	a: MemoryItemEvent | undefined,
	b: MemoryItemEvent | undefined
) => a?.date === b?.date && a?.recurs === b?.recurs;

async function sameSentence(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	said: Pick<SavedItem, "text" | "type">
): Promise<Doc<"memory_items"> | null> {
	const latest = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_fromKit_and_latest", (q) =>
			q
				.eq("emotionalProfileId", profileId)
				.eq("fromKit", undefined)
				.eq("latest", true)
		)
		.order("desc")
		.take(REPEAT_SEARCH);
	return (
		latest.find((k) => k.type === said.type && sameWords(k.text, said.text)) ??
		null
	);
}

/** Where an item's entry goes, and whether it still belongs once written. */
interface EmbedLane {
	label: string;
	status: string;
	stillBelongs: () => Promise<boolean>;
}

/** An own item's lane: kept only while personal memory is, at its generation. */
const ownLane = (
	ctx: Pick<ActionCtx, "runQuery">,
	profileId: Id<"emotional_profiles">,
	generation: number,
	item: LaneItem
): EmbedLane => ({
	label: item.label ?? NO_GRANULAR_LABEL,
	status: ITEM_STATUS,
	stillBelongs: () =>
		ctx.runQuery(internal.memory.items.itemBelongs, {
			generation,
			id: item.id,
			profileId,
		}),
});

/**
 * A kit tool's lane (#1250): kept whatever personal memory is, as kit tools
 * outlive memory off; every reader gates on memory itself.
 */
const kitLane = (
	ctx: Pick<ActionCtx, "runQuery">,
	profileId: Id<"emotional_profiles">,
	item: LaneItem
): EmbedLane => ({
	label: KIT_TOOL_LABEL,
	status: KIT_TOOL_STATUS,
	stillBelongs: () =>
		ctx
			.runQuery(internal.memory.items.kitLaneText, { id: item.id, profileId })
			.then((text) => text !== null),
});

async function embedItem(
	ctx: Parameters<typeof recordEmbedding>[0],
	profileId: Id<"emotional_profiles">,
	item: LaneItem,
	lane: EmbedLane,
	feature: MemoryCostFeature = "memory_items"
): Promise<boolean> {
	try {
		const startedAt = Date.now();
		const entry = await rag.add(ctx, {
			filterValues: [
				{ name: "primaryEmotion", value: NO_PRIMARY_EMOTION },
				{ name: "granularLabel", value: lane.label },
				{ name: "status", value: lane.status },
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
		if (!(await lane.stillBelongs())) {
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

const EMBED_RETRY_MS = [60_000, 10 * 60_000, 60 * 60_000];

async function retryEmbedding(
	ctx: Pick<ActionCtx, "scheduler">,
	failed: {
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
		items: failed.items.map(({ id, importance, label, text }) => ({
			id,
			importance,
			text,
			...(label === undefined ? {} : { label }),
		})),
		profileId: failed.profileId,
	});
}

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

const CORRECTABLE_ITEMS = 40;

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
		const profile = await ctx.db.get("emotional_profiles", profileId);
		return {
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
			plus: v.boolean(),
		})
	),
});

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

interface ItemCorrection {
	id: Id<"memory_items">;
	quote?: string;
	text: string;
}

async function correctItems(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions"> | undefined,
	corrections: ItemCorrection[],
	now: number,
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
		const previous = await ownLatestItem(ctx, profileId, correction.id);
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

/** What a kit tool says, as a kit item holds it; what it opens never changes. */
export type KitToolWords = Pick<MemoryItemTool, "steps" | "whenToUse"> & {
	howToTell: string;
	name: string;
};

/**
 * New words on a kit tool (#1243): the maker's from an update, or the person's
 * own. The next version on its chain, so what it earned (weight, uses) and the
 * kit it came from stay, and it leaves the tool lane as it was for the lane as
 * it is. Nothing when the words are the same.
 */
export async function reviseKitTool(
	ctx: MutationCtx,
	previous: Doc<"memory_items">,
	words: KitToolWords,
	/** The kit version the words came from; unset when they're the person's own. */
	kitVersion?: number
): Promise<void> {
	const source = kitSourceOf(previous);
	if (!(source && previous.tool) || sameToolWords(previous.tool, words)) {
		return;
	}
	const { _creationTime, _id, ...kept } = previous;
	const { howToTell, name, steps, whenToUse } = words;
	const next = {
		...kept,
		chainId: previous.chainId ?? _id,
		createdAt: Date.now(),
		latest: true,
		source: { ...source, version: kitVersion ?? source.version },
		text: name,
		tool: { ...previous.tool, howToTell, name, steps, whenToUse },
		version: previous.version + 1,
	};
	const id = await ctx.db.insert("memory_items", next);
	await ctx.db.patch("memory_items", _id, { latest: false });
	await deleteItemEntries(ctx, previous.emotionalProfileId, [_id]);
	await queueKitToolLane(ctx, previous.emotionalProfileId, [id]);
}

export const sameToolWords = (
	a: Pick<MemoryItemTool, "howToTell" | "name" | "steps" | "whenToUse">,
	b: KitToolWords
): boolean =>
	a.name === b.name &&
	a.whenToUse === b.whenToUse &&
	(a.howToTell ?? "") === b.howToTell &&
	a.steps.length === b.steps.length &&
	a.steps.every((step, at) => step === b.steps[at]);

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

export const embedItems = internalAction({
	args: {
		attempt: v.optional(v.number()),
		feature: v.optional(memoryCostFeatureValidator),
		generation: v.number(),
		items: v.array(
			v.object({
				id: v.id("memory_items"),
				importance: v.number(),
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
			const belongs = await ctx.runQuery(internal.memory.items.itemBelongs, {
				generation,
				id: item.id,
				profileId,
			});
			if (!belongs) {
				continue;
			}
			const lane = ownLane(ctx, profileId, generation, item);
			if (!(await embedItem(ctx, profileId, item, lane, feature))) {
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

/**
 * Embeds kit tools into the tool lane (#1250), whatever personal memory is:
 * kit tools outlive memory off, so their entries do too. The words are read as
 * each one is embedded (`kitLaneText`), and again after: switching memory on or
 * off meanwhile changes whose they are.
 */
export const embedKitTools = internalAction({
	args: {
		attempt: v.optional(v.number()),
		items: v.array(
			v.object({
				id: v.id("memory_items"),
				// Ignored: jobs queued before they went by id alone carry the rest.
				importance: v.optional(v.number()),
				label: v.optional(v.string()),
				text: v.optional(v.string()),
			})
		),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { attempt = 0, items, profileId }) => {
		const failed: { id: Id<"memory_items"> }[] = [];
		for (const { id } of items) {
			const words = () =>
				ctx.runQuery(internal.memory.items.kitLaneText, { id, profileId });
			const text = await words();
			if (text === null) {
				continue;
			}
			const said = { id, importance: TOOL_LANE_IMPORTANCE, text };
			const lane = kitLane(ctx, profileId, said);
			const kept = await embedItem(ctx, profileId, said, lane, "kit_tools");
			const now = kept ? await words() : null;
			if (!kept || (now !== null && now !== text)) {
				failed.push({ id });
			}
		}
		const delay = EMBED_RETRY_MS[attempt];
		if (failed.length > 0 && delay === undefined) {
			console.error("[memoryItems] gave up embedding kit tools", {
				ids: failed.map((i) => i.id),
			});
		} else if (failed.length > 0) {
			await ctx.scheduler.runAfter(delay, internal.memory.items.embedKitTools, {
				attempt: attempt + 1,
				items: failed,
				profileId,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * What a kit tool is embedded as: its words, or the maker's own for one they
 * reworded while personal memory is off (#1243), so nothing of theirs reaches
 * the model then. Null once it's gone or replaced, and with memory off when
 * whose words it has, or the maker's own, can't be found.
 */
export const kitLaneText = internalQuery({
	args: {
		id: v.id("memory_items"),
		profileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, { id, profileId }) => {
		const tool = await latestItem(ctx, profileId, id);
		if (!(tool && isKitTool(tool))) {
			return null;
		}
		const theirs = itemLaneEntry(tool).text;
		if ((await memorySetting(ctx, profileId)).personalMemory) {
			return theirs;
		}
		const copy = await copyOfTool(ctx, tool);
		if (!copy) {
			return null;
		}
		if (copy.entry.userEditedAt === undefined) {
			return theirs;
		}
		const makers = await makersItem(ctx, copy.install.kitId, copy.entry);
		return makers && `${makers.name} ${makers.whenToUse}`;
	},
	returns: v.union(v.string(), v.null()),
});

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

export async function purgeSessionItems(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionIds: Id<"sessions">[]
): Promise<void> {
	const deleted: Doc<"memory_items">[] = [];
	for (const sessionId of sessionIds) {
		deleted.push(...(await deleteSessionItems(ctx, profileId, sessionId)));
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
	await settleDeleted(ctx, profileId, deleted);
}

async function deleteSessionItems(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">
): Promise<Doc<"memory_items">[]> {
	const items = await ctx.db
		.query("memory_items")
		.withIndex("by_sessionId", (q) => q.eq("sessionId", sessionId))
		.collect();
	await deleteItems(ctx, profileId, items);
	return items;
}

/**
 * Erases what a follow-up card's What helped? words kept. A card opened
 * without a session has no session to take them (`purgeCard`).
 */
export async function purgeNoteItems(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<void> {
	const ids = [
		...(card.helpedNote?.kept ?? []),
		...(card.helpedNote?.revised ?? []),
	];
	const items: Doc<"memory_items">[] = [];
	for (const id of ids) {
		const item = await ctx.db.get("memory_items", id);
		if (item && item.emotionalProfileId === card.emotionalProfileId) {
			items.push(item);
		}
	}
	await purgeItemOutcomes(
		ctx,
		items.map((i) => i._id)
	);
	await deleteItems(ctx, card.emotionalProfileId, items);
	await settleDeleted(ctx, card.emotionalProfileId, items);
}

async function deleteItems(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	items: Doc<"memory_items">[]
): Promise<void> {
	await deleteItemEntries(
		ctx,
		profileId,
		items.map((i) => i._id)
	);
	await dropLinesCiting(
		ctx,
		profileId,
		items.map((i) => i._id)
	);
	await deleteCheckIns(
		ctx,
		items.map((i) => i._id)
	);
	for (const item of items) {
		await ctx.db.delete("memory_items", item._id);
	}
}

/** What's left once these are deleted: each chain's newest, and kit items on one. */
async function settleDeleted(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	deleted: Doc<"memory_items">[]
): Promise<void> {
	const lostNewest = deleted.flatMap((item) =>
		item.latest && item.chainId ? [item.chainId] : []
	);
	await restoreNewest(ctx, profileId, [...new Set(lostNewest)]);
	await ownToolsGone(ctx, profileId, deleted);
}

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
		if (newest.event) {
			const now = Date.now();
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
		if (newest.status !== "declined" && newest.forgetId === undefined) {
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
 * One page of a profile's own memory, gone. Kit tools are never drained here:
 * erasure purges them with their installs (`kits/erasure.ts`, the one kit
 * purge), and memory off keeps them (`memoryOff`). They weren't learned, and
 * their installs still point at them (`./kitTools`). What use taught them goes
 * with the outcome events, so each is back at the weight `addKitTool` gives,
 * never used.
 */
export async function drainMemoryItemsPage(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	options: { doNotRecord: boolean; memoryOff: boolean }
): Promise<boolean> {
	const items = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_fromKit_and_latest", (q) =>
			q.eq("emotionalProfileId", profileId).eq("fromKit", undefined)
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
	await ownToolsGone(ctx, profileId, items);
	let full = items.length === PURGE_PAGE;
	if (options.memoryOff) {
		full ||= (await forgetKitToolUse(ctx, profileId)) === PURGE_PAGE;
	}
	for (const table of [
		"memory_item_queue",
		"memory_item_extractions",
		"memory_outcome_events",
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

const KIT_PURGE_PAGE = 50;

/** Which kit tools a purge takes: an install's, or one item's tool chain of it. */
export interface KitToolMatch {
	chainId?: Id<"memory_items">;
	installId: string;
	itemKey?: string;
}

const kitToolsOf = (ctx: QueryCtx, profileId: Id<"emotional_profiles">) =>
	ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_fromKit_and_latest", (q) =>
			q.eq("emotionalProfileId", profileId).eq("fromKit", true)
		);

/** One page of a kit purge's tools: what it deleted, and where the next page starts. */
export interface KitToolsPage {
	continueCursor: string | null;
	deleted: Id<"memory_items">[];
	isDone: boolean;
}

/** One item's tool chain, root and versions, through `by_chainId`. */
async function chainOf(
	ctx: QueryCtx,
	chainId: Id<"memory_items">
): Promise<{ isDone: boolean; tools: Doc<"memory_items">[] }> {
	const versions = await ctx.db
		.query("memory_items")
		.withIndex("by_chainId", (q) => q.eq("chainId", chainId))
		.take(KIT_PURGE_PAGE);
	const root = await ctx.db.get("memory_items", chainId);
	const tools = root
		? [root, ...versions.filter((t) => t._id !== root._id)]
		: versions;
	return { isDone: versions.length < KIT_PURGE_PAGE, tools };
}

/**
 * One page of a kit's tools gone (#1236), every version, with their item-lane
 * entries, outcome events and planned check-ins. Kit tools are found through
 * the `fromKit` index (one item's through its chain), never a scan of memory;
 * a whole install pages that index from `cursor`, so no page reads the last
 * one's rows again. Only `kits/purge.ts` calls it, for uninstall, a removed
 * item, the data wipe and account deletion alike.
 */
export async function purgeKitToolsPage(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	match: KitToolMatch,
	cursor: string | null
): Promise<KitToolsPage> {
	const read = match.chainId
		? { ...(await chainOf(ctx, match.chainId)), continueCursor: null }
		: await kitToolsOf(ctx, profileId)
				.paginate({ cursor, numItems: KIT_PURGE_PAGE })
				.then((page) => ({
					continueCursor: page.continueCursor,
					isDone: page.isDone,
					tools: page.page,
				}));
	const ids = read.tools
		.filter((tool) => {
			const source = tool.emotionalProfileId === profileId && kitSourceOf(tool);
			return (
				source &&
				source.installId === match.installId &&
				(match.itemKey === undefined || source.itemKey === match.itemKey)
			);
		})
		.map((tool) => tool._id);
	await deleteItemEntries(ctx, profileId, ids);
	await purgeItemOutcomes(ctx, ids);
	await deleteCheckIns(ctx, ids);
	for (const id of ids) {
		await ctx.db.delete("memory_items", id);
	}
	return {
		continueCursor: read.continueCursor,
		deleted: ids,
		isDone: read.isDone,
	};
}

/**
 * The install id on any kit tool they still have, for erasure to purge what
 * no install points at any more; null when none is left.
 */
export async function anyKitToolInstall(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<string | null> {
	for await (const tool of kitToolsOf(ctx, profileId)) {
		const source = kitSourceOf(tool);
		if (source) {
			return source.installId;
		}
	}
	return null;
}

/** One page of kit tools back as `addKitTool` made them; how many it reset. */
async function forgetKitToolUse(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<number> {
	await forgetBackOffs(ctx, profileId);
	const learned = await ctx.db
		.query("memory_items")
		.withIndex("by_emotionalProfileId_and_fromKit_and_latest", (q) =>
			q.eq("emotionalProfileId", profileId).eq("fromKit", true)
		)
		.filter((q) =>
			q.or(
				q.neq(q.field("importance"), KIT_TOOL_WEIGHT),
				q.neq(q.field("usedAt"), undefined)
			)
		)
		.take(PURGE_PAGE);
	for (const tool of learned) {
		await ctx.db.patch("memory_items", tool._id, {
			importance: KIT_TOOL_WEIGHT,
			usedAt: undefined,
		});
	}
	return learned.length;
}

export const drainMemoryItems = (
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> =>
	drainMemoryItemsPage(ctx, profileId, {
		doNotRecord: true,
		memoryOff: false,
	});

export const dropItemsForMemoryOff = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		if (
			await drainMemoryItemsPage(ctx, emotionalProfileId, {
				doNotRecord: false,
				memoryOff: true,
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
