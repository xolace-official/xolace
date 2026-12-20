import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import {
	action,
	internalMutation,
	internalQuery,
	mutation,
	query,
} from "./_generated/server";
import { awardAchievement } from "./achievements/award";
import {
	MODERATION_UNAVAILABLE,
	moderateInput,
} from "./ai/providers/moderation";
import { quoteDay } from "./dailyQuotes/day";
import { noteQuoteOpened } from "./dailyQuotes/opened";
import { requireAuth } from "./lib/auth";
import { hasPremium, requirePremium } from "./lib/premium";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { rateLimiter } from "./lib/rateLimits";
import { QUOTE_REPLY_MAX_CHARS } from "./lib/shared";
import { keepsPersonalMemory } from "./memory/gate";
import { recordActivity } from "./streaks/activityLog";

const quoteValidator = v.object({
	_creationTime: v.number(),
	_id: v.id("daily_quotes"),
	createdAt: v.number(),
	date: v.string(),
	emotionalProfileId: v.id("emotional_profiles"),
	isPremium: v.boolean(),
	keptBackground: v.optional(v.string()),
	openedAt: v.optional(v.number()),
	reaction: v.optional(v.union(v.literal("resonates"), v.literal("not_today"))),
	repliedAt: v.optional(v.number()),
	reply: v.optional(v.string()),
	replyModeration: v.optional(
		v.object({
			categories: v.array(v.string()),
			checkedAt: v.number(),
			flagged: v.boolean(),
			unavailable: v.optional(v.boolean()),
		})
	),
	savedAt: v.optional(v.number()),
	sessionContextIds: v.optional(v.array(v.id("sessions"))),
	text: v.string(),
	title: v.optional(v.string()),
	type: v.union(v.literal("session"), v.literal("curated")),
});

/**
 * Today's quotes for the authenticated user: session-derived and/or curated.
 */
export const getToday = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const today = quoteDay(clientNow(args.now));

		const fiveDaysAgo =
			new Date(`${today}T00:00:00Z`).getTime() - 5 * 24 * 60 * 60 * 1000;

		const [
			quotes,
			sessionToday,
			isPremium,
			recentCompletedSession,
			preferences,
		] = await Promise.all([
			ctx.db
				.query("daily_quotes")
				.withIndex("by_profile_date", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("date", today)
				)
				.collect(),
			ctx.db
				.query("sessions")
				.withIndex("by_profile_state", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("state", "completed")
				)
				.order("desc")
				.first()
				.then((s) =>
					s && s.createdAt >= new Date(`${today}T00:00:00Z`).getTime()
						? s
						: null
				),
			hasPremium(ctx, profile),
			ctx.db
				.query("sessions")
				.withIndex("by_profile_state", (q) =>
					q.eq("emotionalProfileId", profile._id).eq("state", "completed")
				)
				.order("desc")
				.first()
				.then((s) => (s && s.createdAt >= fiveDaysAgo ? s : null)),
			ctx.db
				.query("preferences")
				.withIndex("by_profile", (q) => q.eq("emotionalProfileId", profile._id))
				.unique(),
		]);

		const sessionQuote = quotes.find((q) => q.type === "session") ?? null;

		return {
			curated: quotes.find((q) => q.type === "curated") ?? null,
			hasSessionToday: sessionToday !== null,
			replyReaches:
				isPremium &&
				recentCompletedSession !== null &&
				keepsPersonalMemory(preferences),
			replyRemembered: keepsPersonalMemory(preferences),
			savedCount: profile.savedQuoteCount ?? 0,
			saveLocked: !isPremium,
			session: isPremium ? sessionQuote : null,
			sessionLocked:
				!isPremium &&
				(sessionQuote !== null || recentCompletedSession !== null),
		};
	},
	returns: v.object({
		curated: v.union(quoteValidator, v.null()),
		hasSessionToday: v.boolean(),
		replyReaches: v.boolean(),
		replyRemembered: v.boolean(),
		savedCount: v.number(),
		saveLocked: v.boolean(),
		session: v.union(quoteValidator, v.null()),
		sessionLocked: v.boolean(),
	}),
});

async function requireOwnQuote(ctx: MutationCtx, quoteId: Id<"daily_quotes">) {
	const { profile } = await requireAuth(ctx);
	const quote = await ctx.db.get("daily_quotes", quoteId);
	if (!quote) {
		throw new Error("Quote not found");
	}
	if (quote.emotionalProfileId !== profile._id) {
		throw new Error("Not your quote");
	}
	return { profile, quote };
}

const BACKGROUND_KEY = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BACKGROUND_KEY_MAX = 64;
const keptBackground = (key: string | undefined) =>
	key !== undefined &&
	key.length <= BACKGROUND_KEY_MAX &&
	BACKGROUND_KEY.test(key)
		? key
		: undefined;

/**
 * Set a reaction on today's displayed quote.
 * Pass quoteId of whichever quote is currently shown.
 *
 * @deprecated the `"not_today"` member of `reaction` — see the marker below.
 */
export const react = mutation({
	args: {
		quoteId: v.id("daily_quotes"),
		// DEPRECATED(remove-after: app >= 1.10.0): the "not_today" literal only.
		// #303 removed its control, so current clients only ever send "resonates".
		// Removing it THROWS, it does not degrade — a pre-#309 binary calling
		// react({reaction:"not_today"}) fails argument validation and the button
		// visibly breaks. Keep it until the supported version floor has passed.
		reaction: v.union(v.literal("resonates"), v.literal("not_today")),
	},
	handler: async (ctx, args) => {
		const { profile, quote } = await requireOwnQuote(ctx, args.quoteId);
		await ctx.db.patch("daily_quotes", args.quoteId, {
			reaction: args.reaction,
		});
		await noteQuoteOpened(ctx, quote);
		await recordActivity(ctx, {
			actionType: "quotes",
			emotionalProfileId: profile._id,
		});
		return null;
	},
	returns: v.null(),
});

export const clearReaction = mutation({
	args: { quoteId: v.id("daily_quotes") },
	handler: async (ctx, args) => {
		await requireOwnQuote(ctx, args.quoteId);
		await ctx.db.patch("daily_quotes", args.quoteId, { reaction: undefined });
		return null;
	},
	returns: v.null(),
});

/**
 * Keep a quote. Populates the archive; independent of `reaction`. Idempotent.
 * Xolace+ only.
 */
export const save = mutation({
	args: {
		/** The background it was kept with (a catalogue key). Old builds omit it. */
		background: v.optional(v.string()),
		quoteId: v.id("daily_quotes"),
	},
	handler: async (ctx, args) => {
		const { profile, quote } = await requireOwnQuote(ctx, args.quoteId);
		await requirePremium(ctx, profile, "saving quotes");
		await noteQuoteOpened(ctx, quote);
		if (quote.savedAt !== undefined) {
			return null;
		}

		await ctx.db.patch("daily_quotes", args.quoteId, {
			keptBackground: keptBackground(args.background),
			savedAt: Date.now(),
		});
		await ctx.db.patch("emotional_profiles", profile._id, {
			savedQuoteCount: (profile.savedQuoteCount ?? 0) + 1,
			updatedAt: Date.now(),
		});
		await awardAchievement(ctx, profile._id, "first-quote");
		return null;
	},
	returns: v.null(),
});

/**
 * Drop a quote from the archive. The row stays — only `savedAt` clears.
 */
export const unsave = mutation({
	args: { quoteId: v.id("daily_quotes") },
	handler: async (ctx, args) => {
		const { profile, quote } = await requireOwnQuote(ctx, args.quoteId);
		if (quote.savedAt === undefined) {
			return null;
		}

		await ctx.db.patch("daily_quotes", args.quoteId, {
			keptBackground: undefined,
			savedAt: undefined,
		});
		await ctx.db.patch("emotional_profiles", profile._id, {
			savedQuoteCount: Math.max(0, (profile.savedQuoteCount ?? 0) - 1),
			updatedAt: Date.now(),
		});
		return null;
	},
	returns: v.null(),
});

export const REPLY_MAX_LENGTH = QUOTE_REPLY_MAX_CHARS;

/**
 * Write back to today's quote. One reply per quote: sending again overwrites.
 * A flagged reply is still stored.
 */
export const reply = action({
	args: { quoteId: v.id("daily_quotes"), text: v.string() },
	handler: async (ctx, args): Promise<{ flagged: boolean }> => {
		const text = args.text.trim();
		if (text.length === 0) {
			throw new ConvexError({ code: "reply_empty", message: "Reply is empty" });
		}
		if (text.length > REPLY_MAX_LENGTH) {
			throw new ConvexError({
				code: "reply_too_long",
				message: `Reply exceeds ${REPLY_MAX_LENGTH} characters`,
			});
		}

		const { ok, retryAfter } = await ctx.runMutation(
			internal.dailyQuotes.beginReply,
			{
				quoteId: args.quoteId,
			}
		);
		if (!ok) {
			throw new ConvexError({
				code: "rate_limited",
				message: `Too many replies. Try again in ${Math.ceil(retryAfter / 1000)}s`,
			});
		}

		const moderation = await moderateInput(text);
		const unavailable = moderation === MODERATION_UNAVAILABLE;
		const categories = Object.entries(moderation.categories)
			.filter(([, hit]) => hit)
			.map(([name]) => name);

		await ctx.runMutation(internal.dailyQuotes.writeReply, {
			moderation: {
				categories,
				checkedAt: Date.now(),
				flagged: moderation.flagged,
				unavailable,
			},
			quoteId: args.quoteId,
			text,
		});

		return { flagged: moderation.flagged };
	},
	returns: v.object({ flagged: v.boolean() }),
});

export const beginReply = internalMutation({
	args: { quoteId: v.id("daily_quotes") },
	handler: async (ctx, args): Promise<{ ok: boolean; retryAfter: number }> => {
		const { profile } = await requireOwnQuote(ctx, args.quoteId);
		const { ok, retryAfter } = await rateLimiter.limit(ctx, "quoteReply", {
			key: profile._id,
		});
		return { ok, retryAfter: retryAfter ?? 0 };
	},
	returns: v.object({ ok: v.boolean(), retryAfter: v.number() }),
});

export const writeReply = internalMutation({
	args: {
		moderation: v.object({
			categories: v.array(v.string()),
			checkedAt: v.number(),
			flagged: v.boolean(),
			unavailable: v.optional(v.boolean()),
		}),
		quoteId: v.id("daily_quotes"),
		text: v.string(),
	},
	handler: async (ctx, args) => {
		const { quote } = await requireOwnQuote(ctx, args.quoteId);
		await noteQuoteOpened(ctx, quote);
		await ctx.db.patch("daily_quotes", args.quoteId, {
			repliedAt: Date.now(),
			reply: args.text,
			replyModeration: args.moderation,
		});
		await ctx.scheduler.runAfter(0, internal.episodicMemory.ingestReply, {
			quoteId: args.quoteId,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * The archive: saved quotes, newest kept first. Not premium-gated.
 */
export const listSaved = query({
	args: { paginationOpts: paginationOptsValidator },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);

		return await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_saved", (q) =>
				q.eq("emotionalProfileId", profile._id).gt("savedAt", 0)
			)
			.order("desc")
			.paginate(args.paginationOpts);
	},
	returns: v.object({
		continueCursor: v.string(),
		isDone: v.boolean(),
		page: v.array(quoteValidator),
		pageStatus: v.optional(
			v.union(
				v.literal("SplitRecommended"),
				v.literal("SplitRequired"),
				v.null()
			)
		),
		splitCursor: v.optional(v.union(v.string(), v.null())),
	}),
});

export const store = internalMutation({
	args: {
		date: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
		sessionContextIds: v.optional(v.array(v.id("sessions"))),
		text: v.string(),
		title: v.optional(v.string()),
		type: v.union(v.literal("session"), v.literal("curated")),
	},
	handler: async (ctx, args) => {
		const existing = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date_type", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("date", args.date)
					.eq("type", args.type)
			)
			.unique();

		if (existing) {
			console.log(
				`[dailyQuotes:store] Already exists for ${args.emotionalProfileId} ${args.date} ${args.type}, skipping`
			);
			return existing._id;
		}

		const id = await ctx.db.insert("daily_quotes", {
			createdAt: Date.now(),
			date: args.date,
			emotionalProfileId: args.emotionalProfileId,
			isPremium: args.type === "session",
			reaction: undefined,
			sessionContextIds: args.sessionContextIds,
			text: args.text,
			title: args.title,
			type: args.type,
		});

		return id;
	},
	returns: v.id("daily_quotes"),
});

/** Cold-start: immediately generate today's quotes for the current user. */
export const coldStart = action({
	args: {},
	handler: async (ctx) => {
		const profile: { _id: Id<"emotional_profiles"> } | null =
			await ctx.runQuery(internal.dailyQuotes.getMyProfile, {});
		if (!profile) {
			throw new Error("Not authenticated");
		}

		await ctx.scheduler.runAfter(0, internal.jobs.quotesGenerator.processUser, {
			emotionalProfileId: profile._id,
		});
		return null;
	},
	returns: v.null(),
});

export const getMyProfile = internalQuery({
	args: {},
	handler: async (ctx) => {
		const identity = await ctx.auth.getUserIdentity();
		if (!identity) {
			return null;
		}
		const user = await ctx.db
			.query("users")
			.withIndex("by_token", (q) =>
				q.eq("tokenIdentifier", identity.tokenIdentifier)
			)
			.unique();
		if (user?.accountStatus !== "active") {
			return null;
		}
		const profile = await ctx.db.get(
			"emotional_profiles",
			user.emotionalProfileId
		);
		return profile ? { _id: profile._id } : null;
	},
	returns: v.union(v.object({ _id: v.id("emotional_profiles") }), v.null()),
});

export const hasQuotesForToday = internalQuery({
	args: {
		date: v.string(),
		emotionalProfileId: v.id("emotional_profiles"),
	},
	handler: async (ctx, args) => {
		const quotes = await ctx.db
			.query("daily_quotes")
			.withIndex("by_profile_date", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("date", args.date)
			)
			.take(2);
		return quotes.length > 0;
	},
	returns: v.boolean(),
});
