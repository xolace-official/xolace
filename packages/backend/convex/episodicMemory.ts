import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
} from "./_generated/server";
import {
	DEFAULT_IMPORTANCE,
	isActionableFeedback,
	type MemoryFeedback,
	REPLY_IMPORTANCE,
} from "./episodicImportance";
import { isUnread } from "./lib/understandingVocab";
import { recordEmbedding } from "./memory/costLedger";
import type { MemoryCostFeature } from "./memory/costPrices";
import { doNotRecordOf } from "./memory/doNotRecord";
import { REPLY_KEY_PREFIX } from "./memory/episodes";
import { forgottenEntry, withoutForgotten } from "./memory/forgetPolicy";
import { isCrisisSession, keepsPersonalMemory } from "./memory/gate";
import {
	EPISODIC_STATUS,
	NO_GRANULAR_LABEL,
	NO_PRIMARY_EMOTION,
	REPLY_STATUS,
	rag,
} from "./rag";

interface EpisodicSource {
	distilledText: string | null;
	emotionalProfileId: Id<"emotional_profiles">;
	granularLabel: string | null;
	hadWords: boolean;
	importance: number;
	memoryGeneration: number;
	metadataLine: string;
	metadataOnly: boolean;
	mirrorText: string | null;
	primaryEmotion: string;
	rawInput: string | null;
}

function buildComposite(source: EpisodicSource): string {
	if (source.metadataOnly) {
		return source.metadataLine;
	}
	const parts = [
		source.rawInput,
		source.mirrorText,
		source.distilledText,
		source.metadataLine,
	].filter((p): p is string => !!p && p.trim().length > 0);
	return parts.join("\n\n");
}

function metadataLineOf(
	metadata: Doc<"emotional_metadata">,
	theirWords: string[]
): string {
	if (isUnread(metadata)) {
		return "emotion: not read";
	}
	return [
		`emotion: ${metadata.primaryEmotion}`,
		metadata.granularLabel ? `granular: ${metadata.granularLabel}` : null,
		`intensity: ${metadata.intensity}/10`,
		metadata.thematicTags.length > 0
			? `themes: ${metadata.thematicTags.join(", ")}`
			: null,
		theirWords.length > 0 ? `their words: ${theirWords.join(", ")}` : null,
		metadata.temporalContext ? `temporal: ${metadata.temporalContext}` : null,
	]
		.filter((p): p is string => !!p)
		.join(" | ");
}

export const getSessionForEpisodic = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args): Promise<EpisodicSource | null> => {
		const session = await ctx.db.get("sessions", args.sessionId);
		if (!session) {
			return null;
		}

		if (session.kept === false) {
			return null;
		}

		const metadata = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();
		if (!metadata) {
			return null;
		}

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", session.emotionalProfileId)
			)
			.unique();

		const metadataOnly =
			!keepsPersonalMemory(preferences) ||
			isCrisisSession(session) ||
			session.createdAt < (preferences?.personalMemoryResumedAt ?? 0);

		const forgotten = (
			await doNotRecordOf(ctx, session.emotionalProfileId)
		).map(forgottenEntry);
		const without = (text: string | undefined) =>
			text === undefined
				? null
				: withoutForgotten(text, forgotten, session._id);
		const rawInput = without(session.rawInput);
		const keptWords = (rawInput ?? "").toLowerCase();
		const said = (session.rawInput ?? "").toLowerCase();
		const languageTags = metadata.userLanguageTags.filter((tag) => {
			const word = tag.toLowerCase();
			return keptWords.includes(word) || !said.includes(word);
		});

		return {
			distilledText: without(session.distilledText),
			emotionalProfileId: session.emotionalProfileId,
			granularLabel: metadata.granularLabel ?? null,
			hadWords: !!(session.rawInput || session.mirrorText),
			importance: metadata.episodicImportance ?? DEFAULT_IMPORTANCE,
			memoryGeneration: preferences?.personalMemoryGeneration ?? 0,
			metadataLine: metadataLineOf(metadata, metadataOnly ? [] : languageTags),
			metadataOnly,
			mirrorText: without(session.mirrorText),
			primaryEmotion: isUnread(metadata)
				? NO_PRIMARY_EMOTION
				: metadata.primaryEmotion,
			rawInput,
		};
	},
});

export const ingestSession = internalAction({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		try {
			await ingestEpisode(ctx, args.sessionId);
		} catch (error) {
			if (!(error instanceof UnsettledEpisode)) {
				throw error;
			}
			console.error("[episodicMemory]", error.message, error.cause);
			await ctx.scheduler.runAfter(0, internal.memory.purge.retryEpisodes, {
				failedTries: 1,
				sessionIds: [args.sessionId],
			});
		}
	},
});

export class UnsettledEpisode extends Error {
	constructor(sessionId: Id<"sessions">, cause?: unknown) {
		super(`episode ${sessionId} may still hold words from before`, { cause });
		this.name = "UnsettledEpisode";
	}
}

const MAX_INGEST_TRIES = 3;

export async function ingestEpisode(
	ctx: ActionCtx,
	sessionId: Id<"sessions">,
	opts: {
		replacePrior?: boolean;
		feature?: MemoryCostFeature;
	} = {}
): Promise<void> {
	let unconfirmed = false;
	const markWords = () => {
		unconfirmed = true;
	};
	let settled: boolean;
	try {
		settled = await embedEpisode(ctx, sessionId, opts, markWords);
	} catch (error) {
		throw unconfirmed ? new UnsettledEpisode(sessionId, error) : error;
	}
	if (!settled) {
		throw new UnsettledEpisode(sessionId);
	}
}

async function embedEpisode(
	ctx: ActionCtx,
	sessionId: Id<"sessions">,
	opts: { replacePrior?: boolean; feature?: MemoryCostFeature },
	onWords: () => void
): Promise<boolean> {
	let replacePrior = opts.replacePrior === true;
	for (let i = 0; i < MAX_INGEST_TRIES; i++) {
		const source = await ctx.runQuery(
			internal.episodicMemory.getSessionForEpisodic,
			{ sessionId }
		);
		if (!source) {
			return true;
		}
		if (!(source.metadataOnly || source.hadWords)) {
			return true;
		}
		if (replacePrior) {
			await deleteEpisodeVersions(ctx, source.emotionalProfileId, sessionId);
		}
		await addEpisode(ctx, sessionId, source, opts.feature);
		if (source.metadataOnly) {
			return true;
		}
		onWords();
		const setting = await ctx.runQuery(internal.memory.gate.readSetting, {
			profileId: source.emotionalProfileId,
		});
		if (setting.generation === source.memoryGeneration) {
			return true;
		}
		replacePrior = true;
	}
	return false;
}

async function deleteEpisodeVersions(
	ctx: ActionCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">
): Promise<void> {
	const namespace = await rag.getNamespace(ctx, {
		namespace: emotionalProfileId,
	});
	if (namespace) {
		await rag.deleteByKey(ctx, {
			key: sessionId,
			namespaceId: namespace.namespaceId,
		});
	}
}

async function addEpisode(
	ctx: ActionCtx,
	sessionId: Id<"sessions">,
	source: EpisodicSource,
	feature: MemoryCostFeature = "episode"
): Promise<void> {
	const startedAt = Date.now();
	const entry = await rag.add(ctx, {
		filterValues: [
			{ name: "primaryEmotion", value: source.primaryEmotion },
			{
				name: "granularLabel",
				value: source.granularLabel ?? NO_GRANULAR_LABEL,
			},
			{ name: "status", value: EPISODIC_STATUS },
		],
		importance: source.importance,
		key: sessionId,
		namespace: source.emotionalProfileId,
		text: buildComposite(source),
	});
	await recordEmbedding(ctx, {
		eventKey: `episode:${entry.entryId}`,
		feature,
		profileId: source.emotionalProfileId,
		startedAt,
		tokens: entry.usage.tokens,
	});
}

export const applyMemoryFeedback = internalAction({
	args: {
		feedback: v.union(
			v.literal("confirmed"),
			v.literal("refined"),
			v.literal("gave_up"),
			v.literal("abandoned")
		),
		matchedKeys: v.array(v.string()),
	},
	handler: async (ctx, args) => {
		const feedback = args.feedback as MemoryFeedback;
		if (!isActionableFeedback(feedback)) {
			return;
		}

		for (const key of args.matchedKeys) {
			const sessionId = key as Id<"sessions">;
			try {
				const { changed } = await ctx.runMutation(
					internal.emotionalMetadata.adjustEpisodicImportance,
					{ feedback, sessionId }
				);
				if (changed) {
					await ctx.runAction(internal.episodicMemory.ingestSession, {
						sessionId,
					});
				}
			} catch (error) {
				console.error(
					`[applyMemoryFeedback] failed for session ${sessionId}:`,
					error
				);
			}
		}
	},
});

export async function purgeEpisodicEntry(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">
): Promise<void> {
	await purgeEpisodicEntries(ctx, emotionalProfileId, [sessionId]);
}

export async function purgeEpisodicEntries(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	sessionIds: Id<"sessions">[]
): Promise<void> {
	if (sessionIds.length === 0) {
		return;
	}
	const namespace = await rag.getNamespace(ctx, {
		namespace: emotionalProfileId,
	});
	if (!namespace) {
		return;
	}
	for (const sessionId of sessionIds) {
		await rag.deleteByKeyAsync(ctx, {
			key: sessionId,
			namespaceId: namespace.namespaceId,
		});
	}
}

export const EPISODIC_PURGE_HELPERS = {
	reply: "purgeReplyEntries",
	session: "purgeEpisodicEntries",
} as const;

function replyKey(quoteId: Id<"daily_quotes">): string {
	return `${REPLY_KEY_PREFIX}${quoteId}`;
}

export const getReplyForEpisodic = internalQuery({
	args: { quoteId: v.id("daily_quotes") },
	handler: async (
		ctx,
		args
	): Promise<{
		emotionalProfileId: Id<"emotional_profiles">;
		composite: string | null;
	} | null> => {
		const quote = await ctx.db.get("daily_quotes", args.quoteId);
		if (!quote) {
			return null;
		}
		const { emotionalProfileId } = quote;

		const reply = quote.reply?.trim();
		if (!reply) {
			return { composite: null, emotionalProfileId };
		}

		const moderation = quote.replyModeration;
		if (moderation?.flagged || moderation?.unavailable) {
			return { composite: null, emotionalProfileId };
		}

		const preferences = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId)
			)
			.unique();
		if (!keepsPersonalMemory(preferences)) {
			return { composite: null, emotionalProfileId };
		}

		return {
			composite: `reply to a daily thought (${quote.date})\n\n${reply}`,
			emotionalProfileId,
		};
	},
});

export const ingestReply = internalAction({
	args: { quoteId: v.id("daily_quotes") },
	handler: async (ctx, args) => {
		const source = await ctx.runQuery(
			internal.episodicMemory.getReplyForEpisodic,
			{ quoteId: args.quoteId }
		);
		if (!source) {
			return;
		}

		if (source.composite === null) {
			await purgeReplyEntries(ctx, source.emotionalProfileId, [args.quoteId]);
			return;
		}

		const startedAt = Date.now();
		const entry = await rag.add(ctx, {
			filterValues: [
				{ name: "primaryEmotion", value: NO_PRIMARY_EMOTION },
				{ name: "granularLabel", value: NO_GRANULAR_LABEL },
				{ name: "status", value: REPLY_STATUS },
			],
			importance: REPLY_IMPORTANCE,
			key: replyKey(args.quoteId),
			namespace: source.emotionalProfileId,
			text: source.composite,
		});
		await recordEmbedding(ctx, {
			eventKey: `episode:${entry.entryId}`,
			feature: "episode",
			profileId: source.emotionalProfileId,
			startedAt,
			tokens: entry.usage.tokens,
		});
	},
});

export async function purgeReplyEntries(
	ctx: MutationCtx | ActionCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	quoteIds: Id<"daily_quotes">[]
): Promise<void> {
	if (quoteIds.length === 0) {
		return;
	}
	const namespace = await rag.getNamespace(ctx, {
		namespace: emotionalProfileId,
	});
	if (!namespace) {
		return;
	}
	for (const quoteId of quoteIds) {
		await rag.deleteByKeyAsync(ctx, {
			key: replyKey(quoteId),
			namespaceId: namespace.namespaceId,
		});
	}
}

const REPLY_PURGE_BATCH = 100;

export const purgeAllRepliesForProfile = internalMutation({
	args: {
		cursor: v.optional(v.union(v.string(), v.null())),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, args) => {
		const page = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.paginate({ cursor: args.cursor ?? null, numItems: REPLY_PURGE_BATCH });

		await purgeReplyEntries(
			ctx,
			args.emotionalProfileId,
			page.page.filter((q) => q.reply !== undefined).map((q) => q._id)
		);

		if (!page.isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.episodicMemory.purgeAllRepliesForProfile,
				{
					cursor: page.continueCursor,
					emotionalProfileId: args.emotionalProfileId,
				}
			);
		}
	},
});

export const listSessionsForBackfill = internalQuery({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, args) => {
		const page = await ctx.db
			.query("sessions")
			.withIndex("by_date")
			.paginate(args.paginationOpts);
		return {
			continueCursor: page.continueCursor,
			ids: page.page.map((s) => s._id),
			isDone: page.isDone,
		};
	},
});

export const backfill = internalAction({
	args: { cursor: v.optional(v.union(v.string(), v.null())) },
	handler: async (ctx, args) => {
		const page = await ctx.runQuery(
			internal.episodicMemory.listSessionsForBackfill,
			{ paginationOpts: { cursor: args.cursor ?? null, numItems: 25 } }
		);

		for (const sessionId of page.ids) {
			await ctx.runAction(internal.episodicMemory.ingestSession, {
				sessionId,
			});
		}

		if (!page.isDone) {
			await ctx.scheduler.runAfter(0, internal.episodicMemory.backfill, {
				cursor: page.continueCursor,
			});
		}
	},
});
