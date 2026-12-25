import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { mutation, query } from "./_generated/server";
import { awardAchievement } from "./achievements/award";
import { r2 } from "./ai/paths/audioTracks";
import { CATALOG_BY_KEY } from "./ai/paths/catalog";
import { isTryThis } from "./ai/paths/tryThis";
import { CHANNEL_DEDUPE_MS } from "./escalation/events";
import { requireAuth, requireSessionOwnership } from "./lib/auth";
import { hasPremium } from "./lib/premium";
import { clientNow, queryNowArg } from "./lib/queryClock";
import { ERROR_CODES } from "./lib/shared";
import { trackPeaksValidator } from "./lib/validators";
import { captureKindling } from "./paths/analytics";
import { showsKindling, withFreeArg } from "./paths/freeWeek";
import { qualifiesForKindling, queueKindling } from "./paths/settingUp";
import {
	isFlagged,
	isMusicTwig,
	kindlingGates,
	twigMake,
	twigPieceValidator,
	understandingOf,
} from "./pieces/kindling";
import { recordActivity } from "./streaks/activityLog";
import type { Understanding } from "./understanding";

export type TwigKind =
	| "breathing"
	| "bridge"
	| "xolacer"
	| "audio"
	| "music"
	| "read"
	| "try";

function twigKind(actionType: string): TwigKind {
	if (isTryThis(actionType)) {
		return "try";
	}
	if (actionType === "read") {
		return "read";
	}
	if (actionType === "breathing") {
		return "breathing";
	}
	if (actionType === "bridge") {
		return "bridge";
	}
	if (actionType === "xolacer") {
		return "xolacer";
	}
	return actionType.startsWith("music_topic_") ? "music" : "audio";
}

const twigValidator = v.object({
	_id: v.id("path_steps"),
	actionType: v.string(),
	/** Try-this only: the curated step, as offered. */
	detail: v.optional(v.string()),
	kind: v.union(
		v.literal("breathing"),
		v.literal("bridge"),
		v.literal("xolacer"),
		v.literal("audio"),
		v.literal("music"),
		v.literal("read"),
		v.literal("try")
	),
	/**
	 * A loose music twig's offer to make a piece: the session wasn't flagged,
	 * Make isn't paused, and the twig has no piece yet (or its last failed or
	 * was refused).
	 */
	offer: v.optional(v.boolean()),
	order: v.number(),
	params: v.any(),
	/** The piece the maker had made for this twig, on its way or ready. */
	piece: v.optional(twigPieceValidator),
	state: v.union(v.literal("pending"), v.literal("done"), v.literal("skipped")),
	/** Track or entry title for bound audio/music/read, the catalog's for try-this; undefined for breathing + xolacer. */
	title: v.optional(v.string()),
	/**
	 * With `offer`: how close the topic's best track came, for the app's
	 * `piece_offer_shown`. Absent when the search didn't run.
	 */
	topScore: v.optional(v.number()),
	why: v.string(),
});

const NO_OFFER = { flagged: true, paused: true } as const;

const activePath = (ctx: QueryCtx, profileId: Id<"emotional_profiles">) =>
	ctx.db
		.query("paths")
		.withIndex("by_profile_and_status", (q) =>
			q.eq("emotionalProfileId", profileId).eq("status", "active")
		)
		.first();

const FLAGGED_LEVELS = ["gentle", "elevated", "crisis"] as const;
const TALK_LEVELS = ["elevated", "crisis"] as const;

/**
 * Whether a crisis was recorded from `since` on, in a session or outside one: a
 * letter, gift, piece, kit, chat or Telegram. A repeat adds no event of its own, so an
 * outside one from up to `CHANNEL_DEDUPE_MS` before counts too, and Telegram's
 * latest is read from the profile (its card's one event can be older still).
 */
async function escalatedSince(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since: number
): Promise<boolean> {
	const [profile, event, justBefore] = await Promise.all([
		ctx.db.get("emotional_profiles", profileId),
		ctx.db
			.query("escalation_events")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", profileId).gte("createdAt", since)
			)
			.first(),
		// A day of one person's events, at most one a session, one a chat
		// and one for each other source.
		ctx.db
			.query("escalation_events")
			.withIndex("by_profile", (q) =>
				q
					.eq("emotionalProfileId", profileId)
					.gte("createdAt", since - CHANNEL_DEDUPE_MS)
					.lt("createdAt", since)
			)
			.collect(),
	]);
	return (
		event !== null ||
		(profile?.lastTelegramCrisisAt ?? 0) >= since ||
		justBefore.some((e) => (e.source ?? "session") !== "session")
	);
}

/**
 * Whether any of the user's sessions was flagged from `since` on, at any level,
 * by the session, its talk or its Understanding. Escalation events don't say all
 * of it: a gentle flag has none, nor does a talk until it's processed, which can
 * fail for good, nor a second crisis in one session.
 *
 * Sessions go by `updatedAt`, so an older one reopened or read again counts. One
 * indexed row each: a flag is found however many sessions came after it, and one
 * with no Understanding yet says nothing either way. A flag a later reading of
 * the same session lowered still counts (`flagLoweredAt`). A level a talk opened
 * with from earlier sessions (`fromHistory`) doesn't.
 */
async function sessionFlaggedSince(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	since: number
): Promise<boolean> {
	const found = await Promise.all([
		ctx.db
			.query("sessions")
			.withIndex("by_emotionalProfileId_and_flagLoweredAt", (q) =>
				q.eq("emotionalProfileId", profileId).gte("flagLoweredAt", since)
			)
			.first(),
		...TALK_LEVELS.map((level) =>
			ctx.db
				.query("sessions")
				.withIndex("by_profile_and_talkSafety_and_updatedAt", (q) =>
					q
						.eq("emotionalProfileId", profileId)
						.eq("talkSafety.fromHistory", undefined)
						.eq("talkSafety.level", level)
						.gte("updatedAt", since)
				)
				.first()
		),
		...FLAGGED_LEVELS.flatMap((level) => [
			ctx.db
				.query("sessions")
				.withIndex(
					"by_emotionalProfileId_and_safeguardLevel_and_updatedAt",
					(q) =>
						q
							.eq("emotionalProfileId", profileId)
							.eq("safeguardLevel", level)
							.gte("updatedAt", since)
				)
				.first(),
			ctx.db
				.query("emotional_metadata")
				.withIndex(
					"by_emotionalProfileId_and_safeguardLevel_and_createdAt",
					(q) =>
						q
							.eq("emotionalProfileId", profileId)
							.eq("safeguardLevel", level)
							.gte("createdAt", since)
				)
				.first(),
		]),
	]);
	return found.some((row) => row !== null);
}

/**
 * Whether the app may put its quiet Xolace+ line on this kindling (#1337): never
 * once its own session was flagged, or anything since it started was. A calmer
 * session after that doesn't bring it back; the next kindling starts afresh. Nor
 * when its session or that session's Understanding is gone and nothing can say.
 * The plan and the safeguard in force now are the app's to check, with the rest
 * of the pitch rules (`plusOffers.offerContext`).
 */
async function mayCarryPlusLine(
	ctx: QueryCtx,
	path: Doc<"paths">
): Promise<boolean> {
	const session = await ctx.db.get("sessions", path.sessionId);
	if (
		!session ||
		session.escalationTriggered ||
		isFlagged(session.safeguardLevel)
	) {
		return false;
	}
	const understanding = await understandingOf(ctx, session._id);
	if (!understanding || isFlagged(understanding.safeguardLevel)) {
		return false;
	}
	const flagged = await Promise.all([
		sessionFlaggedSince(ctx, path.emotionalProfileId, session.createdAt),
		escalatedSince(ctx, path.emotionalProfileId, session.createdAt),
	]);
	return !flagged.includes(true);
}

/**
 * The one active kindling, or null — null being the common answer: no
 * qualifying session yet, or the last one tended and closed. A user not on Plus
 * has one too (ADR 0021), for a client that sends `withFree`.
 */
export const getActive = query({
	args: {
		now: queryNowArg,
		withFree: withFreeArg,
		/** @deprecated Pre-#412 clients omit it and get no read twigs — they have no card for one. */
		// DEPRECATED(remove-after: app >= 1.11.0): return read twigs unconditionally once no client omits this.
		withRead: v.optional(v.boolean()),
		/** @deprecated Pre-#567 clients omit it and get no try-this twigs — they have no card for one. */
		// DEPRECATED(remove-after: app >= 1.16.0): return try-this twigs unconditionally once no client omits this.
		withTry: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!(await showsKindling(ctx, profile, args.withFree))) {
			return null;
		}

		const path = await activePath(ctx, profile._id);
		if (!path) {
			return null;
		}

		const steps = await ctx.db
			.query("path_steps")
			.withIndex("by_path", (q) => q.eq("pathId", path._id))
			.collect();

		const gates = steps.some(
			(s) => s.pieceId || (s.looseMatch && isMusicTwig(s.actionType))
		)
			? await kindlingGates(ctx, path, clientNow(args.now))
			: NO_OFFER;
		const twigs: Infer<typeof twigValidator>[] = [];
		for (const step of steps.sort((a, b) => a.order - b.order)) {
			const kind = twigKind(step.actionType);
			if (kind === "read" && !args.withRead) {
				continue;
			}
			if (kind === "try" && !args.withTry) {
				continue;
			}
			const curated =
				kind === "try" ? CATALOG_BY_KEY.get(step.actionType) : undefined;
			const slug = (step.params as { slug?: string } | null)?.slug;
			const bound = slug ? await boundBySlug(ctx, kind, slug) : null;
			const { make } = await twigMake(ctx, step, gates);
			twigs.push({
				_id: step._id,
				actionType: step.actionType,
				detail: curated?.detail,
				kind,
				...make,
				...(make.offer &&
					step.looseScore !== undefined && { topScore: step.looseScore }),
				order: step.order,
				params: step.params,
				state: step.state,
				title: curated?.title ?? bound?.title,
				why: step.why,
			});
		}

		return {
			_id: path._id,
			generatedAt: path.generatedAt,
			...((await mayCarryPlusLine(ctx, path)) && { plusLine: true }),
			sessionId: path.sessionId,
			twigs,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			_id: v.id("paths"),
			generatedAt: v.number(),
			/** The quiet Xolace+ line may sit on it. Absent for no, with no reason given. */
			plusLine: v.optional(v.boolean()),
			sessionId: v.id("sessions"),
			twigs: v.array(twigValidator),
		})
	),
});

/**
 * How your latest kindling ended up: its status and each twig's state, or null
 * (none yet). Takes `withFree` like `getActive`.
 */
export const getLatest = query({
	args: { withFree: withFreeArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (!(await showsKindling(ctx, profile, args.withFree))) {
			return null;
		}
		const path = await ctx.db
			.query("paths")
			.withIndex("by_emotionalProfileId_and_generatedAt", (q) =>
				q.eq("emotionalProfileId", profile._id)
			)
			.order("desc")
			.first();
		if (!path) {
			return null;
		}
		const steps = await ctx.db
			.query("path_steps")
			.withIndex("by_path", (q) => q.eq("pathId", path._id))
			.collect();
		return {
			_id: path._id,
			status: path.status,
			twigs: steps.map((s) => ({ _id: s._id, state: s.state })),
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			_id: v.id("paths"),
			status: v.union(
				v.literal("active"),
				v.literal("replaced"),
				v.literal("dismissed"),
				v.literal("completed")
			),
			twigs: v.array(
				v.object({
					_id: v.id("path_steps"),
					state: v.union(
						v.literal("pending"),
						v.literal("done"),
						v.literal("skipped")
					),
				})
			),
		})
	),
});

/**
 * Whether this session's `supportNeed` is light/active — the same grade
 * `generate.run` gates on. Deliberately tier-blind.
 */
export const isKindlingQualifyingSession = query({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args): Promise<boolean> => {
		const { session } = await requireSessionOwnership(ctx, args.sessionId);
		const understanding: Understanding | null = await ctx.runQuery(
			internal.understanding.getUnderstanding,
			{ sessionId: session._id }
		);
		return qualifiesForKindling(understanding);
	},
	returns: v.boolean(),
});

const AUDIO_URL_TTL_SEC = 3600;

/** Whether a track is a twig in this user's own active kindling (ADR 0021). */
async function inActiveKindling(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	trackSlug: string
): Promise<boolean> {
	const path = await activePath(ctx, profileId);
	if (!path) {
		return false;
	}
	const steps = await ctx.db
		.query("path_steps")
		.withIndex("by_path", (q) => q.eq("pathId", path._id))
		.collect();
	return steps.some((step) => {
		const kind = twigKind(step.actionType);
		// A read twig's slug names a Lantern entry, not a track.
		return (
			(kind === "audio" || kind === "music") &&
			(step.params as { slug?: string } | null)?.slug === trackSlug
		);
	});
}

/**
 * A bound track's playable shape — the one read every player goes through,
 * kindling twig or Browse. Needs Plus, or the track to be a twig in the
 * caller's active kindling (ADR 0021); nobody else receives a URL.
 * URLs are minted per request and `expiresAt` tells the client when to come
 * back for a fresh one.
 */
export const getBoundAudioTrack = query({
	args: {
		now: queryNowArg,
		slug: v.string(),
		/**
		 * Refuse with the `plus_required` code. Clients never retry a coded error,
		 * so one that has Plus leaves this out: right after a purchase its retries
		 * outlast the wait for the server to hear of it.
		 */
		withRefusal: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		if (
			!(
				(await hasPremium(ctx, profile)) ||
				(await inActiveKindling(ctx, profile._id, args.slug))
			)
		) {
			const message = "Xolace+ required: audio playback";
			throw args.withRefusal
				? new ConvexError({ code: ERROR_CODES.plusRequired, message })
				: new Error(message);
		}

		const track = await ctx.db
			.query("audio_tracks")
			.withIndex("by_slug", (q) => q.eq("slug", args.slug))
			.unique();
		if (!track?.active) {
			return null;
		}

		const [url, thumbUrl] = await Promise.all([
			r2.getUrl(track.key, { expiresIn: AUDIO_URL_TTL_SEC }),
			r2.getUrl(track.thumbKey, { expiresIn: AUDIO_URL_TTL_SEC }),
		]);
		return {
			attributionText: track.licence?.attributionRequired
				? track.licence.attributionText
				: undefined,
			durationSec: track.durationSec,
			expiresAt: clientNow(args.now) + AUDIO_URL_TTL_SEC * 1000,
			family: track.family,
			narrators: track.narrators,
			peaks: track.peaks,
			showCrisisLine: track.tier === 4,
			slug: track.slug,
			thumbUrl,
			title: track.title,
			trackId: track._id,
			url,
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			attributionText: v.optional(v.string()),
			durationSec: v.number(),
			expiresAt: v.number(),
			family: v.union(v.literal("support"), v.literal("music")),
			narrators: v.optional(v.array(v.string())),
			peaks: v.optional(trackPeaksValidator),
			showCrisisLine: v.boolean(),
			slug: v.string(),
			thumbUrl: v.string(),
			title: v.string(),
			trackId: v.id("audio_tracks"),
			url: v.string(),
		})
	),
});

function boundBySlug(ctx: QueryCtx, kind: TwigKind, slug: string) {
	if (kind === "read") {
		return ctx.db
			.query("library_entries")
			.withIndex("by_slug", (q) => q.eq("slug", slug))
			.unique();
	}
	return ctx.db
		.query("audio_tracks")
		.withIndex("by_slug", (q) => q.eq("slug", slug))
		.unique();
}

async function ownedStep(
	ctx: QueryCtx | MutationCtx,
	stepId: Id<"path_steps">
): Promise<{
	profile: Doc<"emotional_profiles">;
	step: Doc<"path_steps">;
	path: Doc<"paths">;
}> {
	const { profile } = await requireAuth(ctx);
	const step = await ctx.db.get("path_steps", stepId);
	const path = step ? await ctx.db.get("paths", step.pathId) : null;
	if (!(step && path) || path.emotionalProfileId !== profile._id) {
		throw new ConvexError({
			code: "step_not_found",
			message: "Twig not found",
		});
	}
	if (path.status !== "active") {
		throw new ConvexError({
			code: "path_not_active",
			message: "Kindling is no longer active",
		});
	}
	return { path, profile, step };
}

async function settle(
	ctx: MutationCtx,
	path: Doc<"paths">,
	profileId: Id<"emotional_profiles">
) {
	if (path.status !== "active") {
		return;
	}
	const steps = await ctx.db
		.query("path_steps")
		.withIndex("by_path", (q) => q.eq("pathId", path._id))
		.collect();
	if (steps.some((s) => s.state === "pending")) {
		return;
	}
	await ctx.db.patch("paths", path._id, { status: "completed" });
	await awardAchievement(ctx, profileId, "first-kindling");
	await captureKindling(ctx, "path_completed", profileId, {
		pathId: path._id,
		twigs: steps.length,
	});
}

const setState = (
	event: "step_completed" | "step_skipped",
	state: "done" | "skipped"
) =>
	mutation({
		args: {
			/**
			 * What tended a music twig: its own piece or its track, played to
			 * the end. Older apps send none.
			 */
			by: v.optional(v.union(v.literal("piece"), v.literal("track"))),
			stepId: v.id("path_steps"),
		},
		handler: async (ctx, args) => {
			const { profile, step, path } = await ownedStep(ctx, args.stepId);
			if (step.state !== "pending") {
				return null;
			}
			await ctx.db.patch("path_steps", step._id, { state });
			if (state === "done" && step.actionType === "breathing") {
				await recordActivity(ctx, {
					actionType: "sit_with_this",
					emotionalProfileId: profile._id,
				});
			}
			await captureKindling(ctx, event, profile._id, {
				actionType: step.actionType,
				...(args.by && { by: args.by }),
				order: step.order,
				pathId: path._id,
			});
			await settle(ctx, path, profile._id);
			return null;
		},
		returns: v.null(),
	});

/** Mark a twig tended. */
export const completeStep = setState("step_completed", "done");

/** "Not for me" — the skip. */
export const skipStep = setState("step_skipped", "skipped");

/**
 * Fulfil the kindling a free user just bought Plus for. The webhook that flips
 * `hasPremium` may lag the client's purchase confirmation, so scheduling now
 * would no-op again: when Plus is already visible server-side, schedule; else
 * park the session on the profile and let `onEntitlementActivated` run it.
 */
export const requestKindling = mutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, args) => {
		const { profile, session } = await requireSessionOwnership(
			ctx,
			args.sessionId
		);
		if (await hasPremium(ctx, profile)) {
			await queueKindling(ctx, profile._id, session._id, { bought: true });
		} else {
			await ctx.db.patch("emotional_profiles", profile._id, {
				pendingKindlingSessionId: session._id,
			});
		}
		return null;
	},
	returns: v.null(),
});

export const dismiss = mutation({
	args: { pathId: v.id("paths") },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const path = await ctx.db.get("paths", args.pathId);
		if (!path || path.emotionalProfileId !== profile._id) {
			throw new ConvexError({
				code: "path_not_found",
				message: "Kindling not found",
			});
		}
		if (path.status !== "active") {
			return null;
		}
		await ctx.db.patch("paths", path._id, { status: "dismissed" });
		await captureKindling(ctx, "path_dismissed", profile._id, {
			pathId: path._id,
		});
		return null;
	},
	returns: v.null(),
});
