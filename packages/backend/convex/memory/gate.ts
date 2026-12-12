import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import { keepsWordsPrivate } from "../ai/safeguard";
import { renderSemanticProfile } from "../semanticProfiles";
import { recordEmbedding } from "./costLedger";
import type { MemoryCostFeature } from "./costPrices";
import {
	type EpisodicSearch,
	REPLY_KEY_PREFIX,
	type ScoredEpisode,
	searchEpisodes,
} from "./episodes";

// =============================================================
// THE ONE MEMORY GATE (#1075, spec #1073)
//
// Every reader of a user's personal memory (the memory profile, their
// episodes, the words in their Understandings) reads through here, so the
// promises about memory are kept in one place:
//
// - Personal memory off: no words at all. No memory profile, no recall, no
//   "their words"; how sessions felt (emotion, intensity, themes) stays.
// - Crisis sessions (and a talk at elevated, `keepsWordsPrivate`) never feed
//   memory: recall and recited moments never return them, and wherever
//   feelings are counted they come without words.
// - Turning personal memory back on starts fresh: nothing from a session
//   before that moment (`since`) is recited or recalled, only how it felt.
// - Recall returns only episodes of the user's own live sessions, so an
//   embedding a purge missed can't speak for a session that is gone.
//
// The interface, for this and later memory tickets:
// - read for a turn: `openMemory` / `readForTurn`, then `recall`,
//   `readUnderstandings`, `recentMoments` and `recitable`;
// - ingest a session: `episodicMemory.ingestEpisode` decides what an episode
//   holds, with `isCrisisSession` and the same setting;
// - purge the closure: `memory/purge.ts`;
// - correct, confirm and forget: later tickets (memory items, the
//   do-not-record list), behind `MemoryAccess`.
// Nothing outside `memory/` searches a personal namespace or reads the memory
// profile: `memory/boundary.test.ts` holds that line.
// =============================================================

/** Who is reading memory. Recall size and what it may see follow from it. */
export const memoryReaderValidator = v.union(
	v.literal("mirror"),
	v.literal("clarify"),
	v.literal("talk"),
	v.literal("telegram"),
	v.literal("followUp"),
	v.literal("ventAcknowledge"),
	v.literal("dailyQuote"),
	v.literal("notification"),
	v.literal("kindling"),
	v.literal("memoryProfileWriter"),
	v.literal("insights")
);
export type MemoryReader = Infer<typeof memoryReaderValidator>;

/** What the gate decided for one reader of one user. Pass it to `recall`. */
export const memoryAccessValidator = v.object({
	/**
	 * The memory generation this was read under (`personalMemoryGeneration`).
	 * A write built from what was read passes it on and is dropped if memory
	 * was turned off or on since (`memoryUnchanged`).
	 */
	generation: v.number(),
	personalMemory: v.boolean(),
	profileId: v.id("emotional_profiles"),
	reader: memoryReaderValidator,
	/** Memory last turned back on: nothing from a session before it is recited. */
	since: v.number(),
});
export type MemoryAccess = Infer<typeof memoryAccessValidator>;

/** The memory a reader carries into a turn: always in context, never searched. */
export const turnMemoryValidator = v.object({
	access: memoryAccessValidator,
	profile: v.union(v.string(), v.null()),
	profileVersion: v.union(v.number(), v.null()),
});
export type TurnMemory = Infer<typeof turnMemoryValidator>;

/** Whether a session's own words are kept out of memory (crisis rules). */
export const isCrisisSession = (
	session: Pick<Doc<"sessions">, "entryType" | "safeguardLevel">
) => keepsWordsPrivate(session.entryType, session.safeguardLevel);

/** The personal memory setting in a preferences row: on unless turned off (§1.1b). */
export const keepsPersonalMemory = (
	preferences: Pick<Doc<"preferences">, "personalMemoryEnabled"> | null
) => preferences?.personalMemoryEnabled !== false;

/** The personal memory setting as the gate reads it. */
export type MemorySetting = Pick<
	MemoryAccess,
	"generation" | "personalMemory" | "since"
>;

/** The personal memory setting, when it was last turned back on, and its generation. */
export async function memorySetting(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<MemorySetting> {
	const preferences = await ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profileId))
		.unique();
	return {
		generation: preferences?.personalMemoryGeneration ?? 0,
		personalMemory: keepsPersonalMemory(preferences),
		since: preferences?.personalMemoryResumedAt ?? 0,
	};
}

/**
 * Whether a memory write may land under this setting: personal memory is on
 * and, when the writer passes the generation it read under, it hasn't been
 * turned off or on since. A write that read before an off would otherwise
 * put back, after an on, words the purge took out. Writers drop a refused
 * write quietly.
 */
export const settingUnchanged = (
	setting: MemorySetting,
	generation: number | undefined
) =>
	setting.personalMemory &&
	(generation === undefined || setting.generation === generation);

/** `settingUnchanged`, read in the writer's own transaction. */
export async function memoryUnchanged(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	generation: number | undefined
): Promise<boolean> {
	return settingUnchanged(await memorySetting(ctx, profileId), generation);
}

/** The gate's decision for one reader of one user, without the memory profile. */
export async function memoryAccess(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	reader: MemoryReader
): Promise<MemoryAccess> {
	return { ...(await memorySetting(ctx, profileId)), profileId, reader };
}

/** The personal memory setting: on unless the user turned it off. */
export async function personalMemoryOn(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	return (await memorySetting(ctx, profileId)).personalMemory;
}

/**
 * Whether a reader may recite a session's own words (its mirror, their words,
 * its check-in): personal memory on, not a crisis session, and not from before
 * memory was last turned back on.
 */
export const recitable = (
	access: Pick<MemoryAccess, "personalMemory" | "since">,
	session: Pick<Doc<"sessions">, "createdAt" | "entryType" | "safeguardLevel">
) =>
	access.personalMemory &&
	!isCrisisSession(session) &&
	session.createdAt >= access.since;

/** Read for a turn, query side: the gate's decision and the memory profile. */
export async function openMemory(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	reader: MemoryReader
): Promise<TurnMemory> {
	const access = await memoryAccess(ctx, profileId, reader);
	if (!access.personalMemory) {
		return { access, profile: null, profileVersion: null };
	}
	const row = await ctx.db.get("emotional_profiles", profileId);
	const current = row?.currentSemanticProfileId
		? await ctx.db.get("semantic_profiles", row.currentSemanticProfileId)
		: null;
	// A version minted before memory was last turned back on was built from
	// what the purge took out: turning memory off drops the pointer, so only a
	// revert could reach one, and the gate still refuses it.
	const doc = current && current.createdAt >= access.since ? current : null;
	return {
		access,
		profile: doc ? renderSemanticProfile(doc) : null,
		profileVersion: doc?.version ?? null,
	};
}

/** Read for a turn, for actions: `openMemory` behind one query. */
export const readForTurn = internalQuery({
	args: {
		profileId: v.id("emotional_profiles"),
		reader: memoryReaderValidator,
	},
	handler: async (ctx, args) =>
		await openMemory(ctx, args.profileId, args.reader),
	returns: turnMemoryValidator,
});

/** The personal memory setting, for actions: `memorySetting` behind one query. */
export const readSetting = internalQuery({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => await memorySetting(ctx, args.profileId),
	returns: v.object({
		generation: v.number(),
		personalMemory: v.boolean(),
		since: v.number(),
	}),
});

/** The entry type of an Understanding whose session is gone: the default reflection. */
const DEFAULT_ENTRY_TYPE: Doc<"sessions">["entryType"] = "open_prompt";

/** An Understanding as a reader may see it, with its session's entry type. */
export type GatedUnderstanding = Doc<"emotional_metadata"> & {
	/** A crisis session: never recite it, count it only by how it felt. */
	crisis: boolean;
	entryType: Doc<"sessions">["entryType"];
};

/**
 * Understandings as a reader may see them: the user's own words
 * (`userLanguageTags`) only where the session is `recitable`. Everything about
 * how the session felt stays. Crisis is read from the session and from the
 * Understanding, so either one marking it keeps the words out.
 */
export async function gateUnderstandings(
	ctx: QueryCtx,
	access: MemoryAccess,
	rows: Doc<"emotional_metadata">[]
): Promise<GatedUnderstanding[]> {
	const gated: GatedUnderstanding[] = [];
	for (const row of rows) {
		const session = await ctx.db.get("sessions", row.sessionId);
		const entryType = session?.entryType ?? DEFAULT_ENTRY_TYPE;
		const crisis =
			(session ? isCrisisSession(session) : row.riskFlag) ||
			keepsWordsPrivate(entryType, row.safeguardLevel);
		const recited =
			!crisis &&
			recitable(access, {
				createdAt: session?.createdAt ?? row.createdAt,
				entryType,
				safeguardLevel: session?.safeguardLevel,
			});
		gated.push({
			...row,
			crisis,
			entryType,
			userLanguageTags: recited ? row.userLanguageTags : [],
		});
	}
	return gated;
}

/**
 * Whether a reader writes the memory profile. A crisis session never feeds it,
 * not even by how it felt: every reader carries the profile, and a line like
 * "a very heavy night of despair" hints at the crisis as surely as its words.
 */
const writesMemoryProfile = (access: Pick<MemoryAccess, "reader">) =>
	access.reader === "memoryProfileWriter";

/**
 * Keep only what a reader may see of these Understandings: for the memory
 * profile writer, nothing of a crisis session.
 */
export const forReader = (
	access: Pick<MemoryAccess, "reader">,
	rows: GatedUnderstanding[]
) => (writesMemoryProfile(access) ? rows.filter((r) => !r.crisis) : rows);

/**
 * The user's most recent Understandings as a reader may see them, newest
 * first: how each session felt, with their words only where the gate allows.
 * The memory profile writer gets no crisis session at all (`forReader`).
 */
export async function readUnderstandings(
	ctx: QueryCtx,
	access: MemoryAccess,
	limit: number
): Promise<GatedUnderstanding[]> {
	// by_profile_theme is [emotionalProfileId], so desc is newest first.
	return forReader(
		access,
		await gateUnderstandings(
			ctx,
			access,
			await ctx.db
				.query("emotional_metadata")
				.withIndex("by_profile_theme", (q) =>
					q.eq("emotionalProfileId", access.profileId)
				)
				.order("desc")
				.take(limit)
		)
	);
}

/**
 * The user's recent moments for a reader to recite, newest first: never a
 * crisis session, and without their words when personal memory is off.
 */
export async function recentMoments(
	ctx: QueryCtx,
	access: MemoryAccess,
	args: { limit: number; exclude?: Id<"sessions"> }
): Promise<GatedUnderstanding[]> {
	// Headroom for the crisis and excluded rows dropped below.
	const rows = await ctx.db
		.query("emotional_metadata")
		.withIndex("by_profile_createdAt", (q) =>
			q.eq("emotionalProfileId", access.profileId)
		)
		.order("desc")
		.take(args.limit * 2 + 1);
	return (
		await gateUnderstandings(
			ctx,
			access,
			rows.filter((r) => r.sessionId !== args.exclude)
		)
	)
		.filter((u) => !u.crisis)
		.slice(0, args.limit);
}

/** How much each reader recalls, and whether daily-quote replies are in reach. */
const RECALL_POLICY: Partial<
	Record<MemoryReader, { limit: number; replies: boolean }>
> = {
	insights: { limit: 8, replies: false },
	// Replies reach the profile, not the mirror (ADR 0007).
	memoryProfileWriter: { limit: 5, replies: true },
};
const DEFAULT_RECALL = { limit: 3, replies: false };
/** What a reader's recall counts as in the memory cost ledger (#1076). */
const RECALL_FEATURE: Partial<Record<MemoryReader, MemoryCostFeature>> = {
	insights: "memory_profile",
	memoryProfileWriter: "memory_profile",
};
// Extra hits fetched so screening out crisis and stale episodes leaves enough.
const SCREEN_HEADROOM = 4;
// ponytail: a long talk's exclusions crowd out fresh hits past 50.
const MAX_FETCH = 50;

/**
 * Read for a turn, action side: the episodes that match `query`, best first.
 * Empty with personal memory off. Never a crisis session, a session that is
 * gone or another user's; `currentSessionId` and `exclude` are left out.
 * `query` is raw text or a precomputed vector; `null` means that embed failed
 * and reports `failed`, as an outage in the search does. Best-effort: memory
 * can never block a reader.
 */
export async function recall(
	ctx: ActionCtx,
	access: MemoryAccess,
	args: {
		query: string | number[] | null;
		currentSessionId?: string;
		exclude?: string[];
	}
): Promise<EpisodicSearch> {
	if (!access.personalMemory) {
		return { matches: [] };
	}
	if (args.query === null) {
		return { failed: true, matches: [] };
	}
	const policy = RECALL_POLICY[access.reader] ?? DEFAULT_RECALL;
	const skip = new Set(args.exclude);
	if (args.currentSessionId) {
		skip.add(args.currentSessionId);
	}
	try {
		const candidates: ScoredEpisode[] = [];
		const seen = new Set(skip);
		// Read before the embed: the ledger keeps a call after a wipe by it.
		const startedAt = Date.now();
		// Best score first, so the first hit per key is the one kept. The store
		// can hold two entries under one key (one replaced but not yet dropped),
		// and the same episode twice would crowd another out of the limit.
		const { episodes, embedTokens } = await searchEpisodes(ctx, {
			limit: Math.min(policy.limit + SCREEN_HEADROOM + skip.size, MAX_FETCH),
			namespace: access.profileId,
			query: args.query,
			replies: policy.replies,
		});
		await recordEmbedding(ctx, {
			// A search has no id of its own: each one is its own call.
			eventKey: `recall:${crypto.randomUUID()}`,
			feature: RECALL_FEATURE[access.reader] ?? "recall",
			profileId: access.profileId,
			startedAt,
			tokens: embedTokens,
		});
		for (const m of episodes) {
			if (!seen.has(m.key)) {
				seen.add(m.key);
				candidates.push(m);
			}
		}
		const allowed = new Set(
			candidates.length
				? await ctx.runQuery(internal.memory.gate.screenRecall, {
						keys: candidates.map((m) => m.key),
						profileId: access.profileId,
						replies: policy.replies,
					})
				: []
		);
		const kept = candidates
			.filter((m) => allowed.has(m.key))
			.slice(0, policy.limit);
		return {
			matches: kept.map(({ key, text }) => ({ key, text })),
			// The score of what actually reaches the reader, never of a screened hit.
			topScore: kept.length ? Math.max(...kept.map((m) => m.score)) : undefined,
		};
	} catch (error) {
		console.error("memory recall failed", error);
		return { failed: true, matches: [] };
	}
}

/**
 * The recalled keys a reader may see, rechecked in one transaction: personal
 * memory still on (it may have been turned off mid-turn), and each key a live
 * `recitable` session of this user, or a reply where replies are in reach.
 * Checking `since` here also covers an ingest that was already running when
 * memory went off and embedded words after the rebuild.
 */
export const screenRecall = internalQuery({
	args: {
		keys: v.array(v.string()),
		profileId: v.id("emotional_profiles"),
		replies: v.boolean(),
	},
	handler: async (ctx, args) => {
		const setting = await memorySetting(ctx, args.profileId);
		if (!setting.personalMemory) {
			return [];
		}
		const allowed: string[] = [];
		for (const key of args.keys) {
			if (key.startsWith(REPLY_KEY_PREFIX)) {
				if (args.replies) {
					allowed.push(key);
				}
				continue;
			}
			const id = ctx.db.normalizeId("sessions", key);
			const session = id ? await ctx.db.get("sessions", id) : null;
			if (
				session &&
				session.emotionalProfileId === args.profileId &&
				session.kept !== false &&
				recitable(setting, session)
			) {
				allowed.push(key);
			}
		}
		return allowed;
	},
	returns: v.array(v.string()),
});
