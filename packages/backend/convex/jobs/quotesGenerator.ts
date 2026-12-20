import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
} from "../_generated/server";
import { distillQuoteForUser } from "../ai/quotesDistiller";
import { clientNow, queryNowArg } from "../lib/queryClock";

const BATCH_SIZE = 20;

function utcDateString(): string {
	return new Date().toISOString().split("T")[0];
}

export const getNextBatch = internalQuery({
	args: {
		cursor: v.union(v.string(), v.null()),
	},
	handler: async (ctx, args) => {
		const result = await ctx.db
			.query("emotional_profiles")
			.paginate({ cursor: args.cursor, numItems: BATCH_SIZE });

		return {
			continueCursor: result.continueCursor,
			isDone: result.isDone,
			page: result.page.map((p) => p._id),
		};
	},
});

export const getProfileStatus = internalQuery({
	args: {
		date: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		// When the caller read the clock: a query can't (lib/queryClock.ts).
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date_type", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("date", args.date)
					.eq("type", "curated")
			)
			.unique();

		if (existing) {
			return { active: false, alreadyDone: true, prefs: null };
		}

		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.unique();

		if (
			prefs?.quotes !== undefined ||
			prefs?.notifications.dailyQuote?.enabled === true
		) {
			return { active: true, alreadyDone: false, prefs };
		}

		const thirtyDaysAgo = clientNow(args.now) - 30 * 24 * 60 * 60 * 1000;
		const recentSession = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.gte("createdAt", thirtyDaysAgo)
			)
			.first();

		return { active: !!recentSession, alreadyDone: false, prefs };
	},
});

export const storeCuratedAndMarkShown = internalMutation({
	args: {
		date: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		quoteId: v.id("quotes"),
		text: v.string(),
		title: v.optional(v.string()),
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date_type", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("date", args.date)
					.eq("type", "curated")
			)
			.unique();

		if (!existing) {
			await ctx.db.insert("daily_quotes", {
				createdAt: Date.now(),
				date: args.date,
				emotionalProfileId: args.emotionalProfileId,
				isPremium: false,
				reaction: undefined,
				text: args.text,
				title: args.title,
				type: "curated",
			});
		}

		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", args.emotionalProfileId)
			)
			.unique();

		if (prefs?.quotes) {
			const updated = [
				...(prefs.quotes.shownQuoteIds ?? []),
				args.quoteId,
			].slice(-500);
			await ctx.db.patch("preferences", prefs._id, {
				quotes: { ...prefs.quotes, shownQuoteIds: updated },
			});
		}
	},
});

export const processUser = internalAction({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, args) => {
		const date = utcDateString();

		const {
			alreadyDone,
			active,
			prefs,
		}: {
			alreadyDone: boolean;
			active: boolean;
			prefs: {
				quotes?: {
					themes: string[];
					notificationEnabled: boolean;
					notificationTime?: string;
					shownQuoteIds: string[];
				};
			} | null;
		} = await ctx.runQuery(internal.jobs.quotesGenerator.getProfileStatus, {
			date,
			emotionalProfileId: args.emotionalProfileId,
			now: Date.now(),
		});

		if (alreadyDone) {
			console.log(
				`[quotesGenerator:processUser] Already done for ${args.emotionalProfileId} on ${date}`
			);
			return;
		}
		if (!active) {
			return;
		}

		const themes = prefs?.quotes?.themes ?? [];
		const shownQuoteIds = (prefs?.quotes?.shownQuoteIds ??
			[]) as Id<"quotes">[];

		const isPremium: boolean = await ctx.runQuery(
			internal.premium.checkPremiumForProfile,
			{ emotionalProfileId: args.emotionalProfileId }
		);
		if (isPremium) {
			await distillQuoteForUser(ctx, {
				date,
				emotionalProfileId: args.emotionalProfileId,
				preferredThemes: themes,
			});
		}

		const curatedQuote: {
			_id: Id<"quotes">;
			text: string;
			title?: string;
		} | null = await ctx.runQuery(internal.quotes.pickCuratedQuote, {
			emotionalProfileId: args.emotionalProfileId,
			shownQuoteIds,
			themes,
		});

		if (curatedQuote) {
			await ctx.runMutation(
				internal.jobs.quotesGenerator.storeCuratedAndMarkShown,
				{
					date,
					emotionalProfileId: args.emotionalProfileId,
					quoteId: curatedQuote._id,
					text: curatedQuote.text,
					title: curatedQuote.title,
				}
			);
		}

		console.log(
			`[quotesGenerator:processUser] Done for ${args.emotionalProfileId} on ${date}`
		);
	},
});

export const generateForNextBatch = internalAction({
	args: {
		cursor: v.union(v.string(), v.null()),
	},
	handler: async (ctx, args) => {
		const isProd = process.env.CONVEX_ENV === "production";
		if (!isProd) {
			console.log("[quotesGenerator] Not production, skipping nightly run");
			return;
		}

		const {
			page,
			isDone,
			continueCursor,
		}: {
			page: Id<"emotional_profiles">[];
			isDone: boolean;
			continueCursor: string;
		} = await ctx.runQuery(internal.jobs.quotesGenerator.getNextBatch, {
			cursor: args.cursor,
		});

		for (const profileId of page) {
			await ctx.scheduler.runAfter(
				0,
				internal.jobs.quotesGenerator.processUser,
				{ emotionalProfileId: profileId }
			);
		}

		console.log(
			`[quotesGenerator] Dispatched ${page.length} users, isDone=${isDone}`
		);

		if (!isDone) {
			await ctx.scheduler.runAfter(
				0,
				internal.jobs.quotesGenerator.generateForNextBatch,
				{ cursor: continueCursor }
			);
		}
	},
});
