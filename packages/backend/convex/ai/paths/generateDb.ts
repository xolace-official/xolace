import { v } from "convex/values";
import type { Doc, Id } from "../../_generated/dataModel";
import type { QueryCtx } from "../../_generated/server";
import { internalMutation, internalQuery } from "../../_generated/server";
import { type Compounding, compoundingFor } from "../../compounding/stretches";
import { clientNow, queryNowArg } from "../../lib/queryClock";
import { rateLimiter } from "../../lib/rateLimits";
import { domainOf, lifeAreasOf } from "../../lib/understandingVocab";
import { readRow } from "../../library/reads";
import { openMemory } from "../../memory/gate";
import { captureKindling } from "../../paths/analytics";
import {
	type KindlingAllowance,
	kindlingAllowance,
} from "../../paths/freeWeek";
import { clearSettingUp, kindlingSlot } from "../../paths/settingUp";
import { MAX_TURNS } from "../../sessionTurns";
import { buildAccumulatedInput, entryForAi } from "../prompts/accumulatedInput";
import {
	type BindEntry,
	type BindTrack,
	type BindUnderstanding,
	understoodEmotions,
} from "./bind";
import { type KindlingHistory, loadHistory } from "./history";
import type { PathsPromptUnderstanding, PromptCompounding } from "./prompt";
import { tendedBefore } from "./tendedBefore";
import { trackSearchLogValidator } from "./trackSearch";

export interface GenerateContext {
	binding: BindUnderstanding;
	compounding: PromptCompounding[];
	entries: BindEntry[];
	history: KindlingHistory;
	profile: string | null;
	readsAllowed: boolean;
	semanticProfileId: Doc<"emotional_profiles">["currentSemanticProfileId"];
	sessionText: string | null;
	tracks: BindTrack[];
	understanding: PathsPromptUnderstanding;
}

/** Why the user may not get one: `kindlingAllowance`'s reason. */
export interface NotAllowed {
	refused: Extract<KindlingAllowance, { allowed: false }>["reason"];
}

const MAX_TRACKS = 2000;

const MAX_ENTRIES_PER_FACET = 200;

async function loadReadCandidates(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	u: Doc<"emotional_metadata">
): Promise<BindEntry[]> {
	if (!readsAllowed(u)) {
		return [];
	}
	const wanted = [
		...understoodEmotions(u).map((slug) => ({ axis: "emotion", slug })),
		...u.thematicTags.map((slug) => ({ axis: "lifeArea", slug })),
	];
	const matched = new Map<
		Id<"library_entries">,
		{ emotions: string[]; lifeAreas: string[] }
	>();
	for (const { axis, slug } of wanted) {
		const rows = await ctx.db
			.query("library_entry_facets")
			.withIndex("by_axis_and_slug", (q) => q.eq("axis", axis).eq("slug", slug))
			.take(MAX_ENTRIES_PER_FACET);
		for (const row of rows) {
			const m = matched.get(row.entryId) ?? { emotions: [], lifeAreas: [] };
			(axis === "emotion" ? m.emotions : m.lifeAreas).push(slug);
			matched.set(row.entryId, m);
		}
	}

	const entries: BindEntry[] = [];
	for (const [entryId, m] of matched) {
		const entry = await ctx.db.get("library_entries", entryId);
		if (!entry?.active) {
			continue;
		}
		if ((await readRow(ctx, profileId, entryId))?.finishedAt !== undefined) {
			continue;
		}
		entries.push({ slug: entry.slug, ...m });
	}
	return entries;
}

const readsAllowed = (u: Doc<"emotional_metadata">) =>
	u.safeguardLevel !== "elevated" && u.safeguardLevel !== "crisis";

const DAY_MS = 86_400_000;

async function touchedCompounding(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	u: Doc<"emotional_metadata">,
	now: number
): Promise<Compounding[]> {
	if (u.safeguardLevel === "elevated" || u.safeguardLevel === "crisis") {
		return [];
	}
	if ((await ctx.db.get("sessions", u.sessionId))?.kept === false) {
		return [];
	}
	const touched = new Set(u.thematicTags.map(domainOf));
	return (await compoundingFor(ctx, profileId, { now })).filter((c) =>
		touched.has(c.domain)
	);
}

export const getContext = internalQuery({
	args: {
		bought: v.optional(v.boolean()),
		emotionalProfileId: v.id("emotional_profiles"),
		now: queryNowArg,
		sessionId: v.id("sessions"),
		withFree: v.optional(v.boolean()),
	},
	handler: async (ctx, args): Promise<GenerateContext | NotAllowed | null> => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile) {
			return null;
		}

		const u = await ctx.db
			.query("emotional_metadata")
			.withIndex("by_session", (q) => q.eq("sessionId", args.sessionId))
			.unique();
		const supportNeed = u?.supportNeed ?? "none";
		if (!u || supportNeed === "none") {
			return null;
		}

		const now = clientNow(args.now);
		const allowance = await kindlingAllowance(ctx, profile, {
			bought: args.bought,
			now,
			withFree: args.withFree,
		});
		if (!allowance.allowed) {
			return { refused: allowance.reason };
		}
		const memory = await openMemory(ctx, profile._id, "kindling", now);

		const compounding: PromptCompounding[] = [];
		const reofferSlugs: string[] = [];
		for (const c of await touchedCompounding(ctx, profile._id, u, now)) {
			const before = c.returning
				? await tendedBefore(ctx, profile._id, c.domain, c.startedAt)
				: undefined;
			reofferSlugs.push(...(before?.slugs ?? []));
			compounding.push({
				days: (now - c.startedAt) / DAY_MS,
				domain: c.domain,
				returning: c.returning,
				state: c.state,
				tendedBefore: before?.types,
			});
		}
		const matchKeys = memory.access.personalMemory
			? (u.episodicMatchKeys ?? [])
			: [];
		const history = await loadHistory(
			ctx,
			profile._id,
			matchKeys,
			now,
			args.sessionId
		);
		const tracks = (await ctx.db.query("audio_tracks").take(MAX_TRACKS))
			.filter((t) => t.active)
			.map(({ slug, family, topic, secondaryTopic, tags, active, series }) => ({
				active,
				family,
				secondaryTopic,
				series,
				slug,
				tags,
				topic,
			}));

		return {
			binding: {
				compoundingTags: compounding.flatMap((c) => lifeAreasOf(c.domain)),
				lastOfferedSlugs: history.lastOfferedSlugs,
				previousTrackSlugs: history.previousTrackSlugs,
				primaryEmotion: u.primaryEmotion,
				reofferSlugs,
				secondaryEmotion: u.secondaryEmotion,
				skippedSlugs: history.skippedSlugs,
				suggestedSpecialty: u.suggestedSpecialty,
				thematicTags: u.thematicTags,
			},
			compounding,
			entries: await loadReadCandidates(ctx, profile._id, u),
			history,
			profile: memory.profile,
			readsAllowed: readsAllowed(u),
			semanticProfileId: memory.profile
				? profile.currentSemanticProfileId
				: undefined,
			sessionText: await loadSessionText(ctx, args.sessionId),
			tracks,
			understanding: {
				granularLabel: u.granularLabel,
				intensity: u.intensity,
				primaryEmotion: u.primaryEmotion,
				safeguardLevel: u.safeguardLevel,
				specificity: u.specificity,
				supportNeed,
				temporalContext: u.temporalContext,
				thematicTags: u.thematicTags,
				userLanguageTags: u.userLanguageTags,
			},
		};
	},
});

async function loadSessionText(ctx: QueryCtx, sessionId: Id<"sessions">) {
	const session = await ctx.db.get("sessions", sessionId);
	if (session?.rawInput === undefined) {
		return null;
	}
	const turns = await ctx.db
		.query("session_turns")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.take(MAX_TURNS);
	const text = buildAccumulatedInput(entryForAi(session), turns);
	return text.trim() ? text : null;
}

const twigValidator = v.object({
	actionType: v.string(),
	looseMatch: v.optional(v.boolean()),
	looseScore: v.optional(v.number()),
	order: v.number(),
	params: v.any(),
	why: v.string(),
});

export const write = internalMutation({
	args: {
		bought: v.optional(v.boolean()),
		completionTokens: v.optional(v.number()),
		emotionalProfileId: v.id("emotional_profiles"),
		historyKinds: v.optional(v.array(v.string())),
		model: v.string(),
		modelVersion: v.string(),
		promptTokens: v.optional(v.number()),
		readFallback: v.optional(v.boolean()),
		readSearch: v.optional(
			v.union(v.literal("ran"), v.literal("failed"), v.literal("skipped"))
		),
		readTopScore: v.optional(v.number()),
		semanticProfileId: v.optional(v.id("semantic_profiles")),
		sessionId: v.id("sessions"),
		settingUpAt: v.optional(v.number()),
		trackSearch: v.optional(v.array(trackSearchLogValidator)),
		twigs: v.array(twigValidator),
		withFree: v.optional(v.boolean()),
		withheld: v.optional(v.array(v.string())),
	},
	handler: async (ctx, args) => {
		// Again here, in the transaction that writes: two sessions ending close
		// together both passed `getContext`.
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		const allowance: KindlingAllowance = profile
			? await kindlingAllowance(ctx, profile, {
					bought: args.bought,
					now: Date.now(),
					withFree: args.withFree,
				})
			: { allowed: false, reason: "plus_required" };
		if (!allowance.allowed) {
			return { refused: allowance.reason };
		}
		const slot = await rateLimiter.limit(
			ctx,
			"pathsGenerate",
			kindlingSlot(args.emotionalProfileId)
		);
		if (!slot.ok) {
			return null;
		}

		const previous = await ctx.db
			.query("paths")
			.withIndex("by_profile_and_status", (q) =>
				q
					.eq("emotionalProfileId", args.emotionalProfileId)
					.eq("status", "active")
			)
			.take(10);
		for (const path of previous) {
			await ctx.db.patch("paths", path._id, { status: "replaced" });
		}

		const pathId = await ctx.db.insert("paths", {
			completionTokens: args.completionTokens,
			emotionalProfileId: args.emotionalProfileId,
			emotionalProfileVersionId: args.semanticProfileId,
			generatedAt: Date.now(),
			model: args.model,
			modelVersion: args.modelVersion,
			promptTokens: args.promptTokens,
			sessionId: args.sessionId,
			status: "active",
		});
		for (const twig of args.twigs) {
			await ctx.db.insert("path_steps", { pathId, ...twig, state: "pending" });
		}
		if (args.settingUpAt !== undefined) {
			await clearSettingUp(ctx, args.sessionId, args.settingUpAt);
		}

		for (const path of previous) {
			await captureKindling(ctx, "path_replaced", args.emotionalProfileId, {
				pathId: path._id,
				replacedBySessionId: args.sessionId,
			});
		}
		await captureKindling(ctx, "path_generated", args.emotionalProfileId, {
			actionTypes: args.twigs.map((t) => t.actionType),
			historyKinds: args.historyKinds ?? [],
			modelVersion: args.modelVersion,
			pathId,
			readFallback: args.readFallback,
			readSearch: args.readSearch,
			readTopScore: args.readTopScore,
			sessionId: args.sessionId,
			trackSearch: args.trackSearch ?? [],
			twigs: args.twigs.length,
			withheld: args.withheld ?? [],
		});
		return pathId;
	},
	/** Null when today's slot is spent. */
	returns: v.union(
		v.id("paths"),
		v.object({
			refused: v.union(
				v.literal("free_week_used"),
				v.literal("plus_required"),
				v.literal("rate_limited")
			),
		}),
		v.null()
	),
});
