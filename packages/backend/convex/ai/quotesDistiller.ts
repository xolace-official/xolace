import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	type ActionCtx,
	internalAction,
	internalQuery,
} from "../_generated/server";
import { isUnread } from "../lib/understandingVocab";
import { memorySetting } from "../memory/gate";
import {
	buildQuotePrompt,
	type QuoteReply,
	REPLY_CONTEXT_WINDOW_DAYS,
	selectReplyContext,
} from "./quotesPrompt";
import { dailyAngleSeed } from "./quotesQuality";
import { requestQuoteText } from "./quotesRequest";

export const loadEmotionalContext = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		referenceDate: v.number(),
	},
	handler: async (ctx, args) => {
		const fiveDaysAgo = args.referenceDate - 5 * 24 * 60 * 60 * 1000;

		const recentSessions = (
			await ctx.db
				.query("sessions")
				.withIndex("by_profile_state", (q) =>
					q
						.eq("emotionalProfileId", args.emotionalProfileId)
						.eq("state", "completed")
				)
				.order("desc")
				.take(2)
		).filter((s) => s.createdAt >= fiveDaysAgo);

		if (recentSessions.length === 0) {
			return null;
		}

		const contextItems: NonNullable<EmotionalContext>["sessions"] = [];
		for (const session of recentSessions) {
			const metadata = await ctx.db
				.query("emotional_metadata")
				.withIndex("by_session", (q) => q.eq("sessionId", session._id))
				.unique();

			if (metadata && !isUnread(metadata)) {
				contextItems.push({
					granularLabel: metadata.granularLabel,
					intensity: metadata.intensity,
					primaryEmotion: metadata.primaryEmotion,
					sessionCreatedAt: session.createdAt,
					sessionId: session._id,
					thematicTags: metadata.thematicTags,
				});
			}
		}

		return contextItems.length > 0
			? {
					sessionIds: contextItems.map((c) => c.sessionId),
					sessions: contextItems,
				}
			: null;
	},
});

export const loadRecentQuotes = internalQuery({
	args: {
		beforeDate: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, args) => {
		const rows = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.lt("date", args.beforeDate)
			)
			.order("desc")
			.take(14);

		const recent = rows.filter((r) => r.type === "session").slice(0, 7);

		return {
			texts: recent.map((r) => r.text),
			titles: recent.map((r) => r.title).filter((t): t is string => !!t),
		};
	},
});

export const loadRecentReplies = internalQuery({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		referenceDate: v.number(),
	},
	handler: async (ctx, args) => {
		const setting = await memorySetting(ctx, args.emotionalProfileId);
		if (!setting.personalMemory) {
			return [];
		}
		const cutoffMs =
			args.referenceDate - REPLY_CONTEXT_WINDOW_DAYS * 24 * 60 * 60 * 1000;
		const cutoffDate = new Date(cutoffMs).toISOString().slice(0, 10);

		const rows = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.gte("date", cutoffDate)
			)
			.order("desc")
			.take(20);

		const candidates: QuoteReply[] = rows
			.filter(
				(r) =>
					r.reply !== undefined &&
					r.repliedAt !== undefined &&
					r.repliedAt >= setting.since
			)
			.map((r) => ({
				flagged:
					(r.replyModeration?.flagged ?? false) ||
					(r.replyModeration?.unavailable ?? false),
				repliedAt: r.repliedAt as number,
				text: r.reply as string,
			}));

		return selectReplyContext(candidates, args.referenceDate);
	},
});

type EmotionalContext = {
	sessions: {
		sessionId: Id<"sessions">;
		sessionCreatedAt: number;
		primaryEmotion: string;
		granularLabel?: string;
		thematicTags: string[];
		intensity: number;
	}[];
	sessionIds: Id<"sessions">[];
} | null;

export async function distillQuoteForUser(
	ctx: ActionCtx,
	args: {
		emotionalProfileId: Id<"emotional_profiles">;
		date: string;
		preferredThemes: string[];
	}
): Promise<string | null> {
	try {
		const refMs = new Date(`${args.date}T00:00:00Z`).getTime();

		const [context, recentQuotes, memory, replies, dayShape] =
			await Promise.all([
				ctx.runQuery(internal.ai.quotesDistiller.loadEmotionalContext, {
					emotionalProfileId: args.emotionalProfileId,
					referenceDate: refMs,
				}) as Promise<EmotionalContext>,
				ctx.runQuery(internal.ai.quotesDistiller.loadRecentQuotes, {
					beforeDate: args.date,
					emotionalProfileId: args.emotionalProfileId,
				}) as Promise<{ texts: string[]; titles: string[] }>,
				ctx.runQuery(internal.memory.gate.readForTurn, {
					now: Date.now(),
					profileId: args.emotionalProfileId,
					reader: "dailyQuote",
				}),
				ctx.runQuery(internal.ai.quotesDistiller.loadRecentReplies, {
					emotionalProfileId: args.emotionalProfileId,
					referenceDate: refMs,
				}) as Promise<{ text: string; repliedAt: number }[]>,
				ctx.runQuery(internal.memory.gate.readQuoteDay, {
					date: args.date,
					now: Date.now(),
					profileId: args.emotionalProfileId,
				}),
			]);

		if (!context) {
			console.log(
				`[quotesDistiller] No recent sessions for ${args.emotionalProfileId}, skipping session-derived quote`
			);
			return null;
		}

		const angleSeed = dailyAngleSeed(args.date);
		const renderedProfile = memory.profile;

		const { systemPrompt, userPrompt } = buildQuotePrompt({
			angleSeed,
			...(dayShape ? { dayShape } : {}),
			now: refMs,
			preferredThemes: args.preferredThemes,
			recentQuoteTexts: recentQuotes.texts,
			recentQuoteTitles: recentQuotes.titles,
			renderedProfile,
			replies,
			sessions: context.sessions,
		});

		const quote = await requestQuoteText({
			label: args.emotionalProfileId,
			systemPrompt,
			userPrompt,
		});

		if (!quote) {
			return null;
		}

		const quoteId = await ctx.runMutation(internal.dailyQuotes.store, {
			date: args.date,
			emotionalProfileId: args.emotionalProfileId,
			sessionContextIds: context.sessionIds,
			text: quote.text,
			title: quote.title,
			type: "session",
		});

		console.log(
			`[quotesDistiller] Stored session-derived quote ${quoteId} for ${args.emotionalProfileId} (${args.date})`
		);
		return quote.text;
	} catch (err) {
		const message = err instanceof Error ? err.message : String(err);
		console.error(
			`[quotesDistiller] Failed for ${args.emotionalProfileId}: ${message}`
		);
		return null;
	}
}

export const generateForUser = internalAction({
	args: {
		date: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		preferredThemes: v.array(v.string()),
	},
	handler: (ctx, args) => distillQuoteForUser(ctx, args),
});
