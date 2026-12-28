import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx, action } from "../../_generated/server";
import { rateLimiter } from "../../lib/rateLimits";
import { posthog } from "../../posthog";
import { suggestionValidator } from "../../xolacerChat";
import { SIMILARITY_FLOOR, similarityBand } from "../paths/bind";
import { searchXolacers } from "./embed";

type Suggestion = Infer<typeof suggestionValidator>;

const offerArgs = { sessionId: v.id("sessions") };
const offerValidator = v.union(v.null(), suggestionValidator);

/**
 * The one xolacer this session would offer, closest in meaning (#570, ADR
 * 0021).
 *
 * Stores nothing. Not reactive: callers ask once.
 *
 * The embed is rate limited per profile (`xolacerSuggestion`); past it the
 * old ranker answers alone, so a caller is never refused.
 */
async function offerFor(
	ctx: ActionCtx,
	args: { chatV1: boolean; sessionId: Id<"sessions"> }
): Promise<Suggestion | null> {
	const eligible: {
		emotionalProfileId: Id<"emotional_profiles">;
		rawInput?: string;
		candidates: Suggestion[];
	} | null = await ctx.runQuery(
		internal.xolacerChat.suggestionCandidates,
		args
	);
	if (!eligible || eligible.candidates.length === 0) {
		return null;
	}
	const { emotionalProfileId, rawInput, candidates } = eligible;
	const log = (search: "ran" | "failed" | "skipped", topScore?: number) =>
		logSearch(ctx, emotionalProfileId, candidates, search, topScore);
	if (
		candidates.length === 1 ||
		!rawInput ||
		!(
			await rateLimiter.limit(ctx, "xolacerSuggestion", {
				key: emotionalProfileId,
			})
		).ok
	) {
		await log("skipped");
		return candidates[0];
	}

	const similarity = await searchXolacers(ctx, rawInput);
	if (!similarity) {
		await log("failed");
		return candidates[0];
	}
	const scores = candidates
		.map((c) => similarity[c.xolacerProfileId])
		.filter((s) => s !== undefined);
	await log("ran", scores.length > 0 ? Math.max(...scores) : undefined);
	const band = (id: Suggestion["xolacerProfileId"]) => {
		const score = similarity[id];
		return score !== undefined && score >= SIMILARITY_FLOOR.xolacer
			? similarityBand(score)
			: -1;
	};
	return [...candidates].sort(
		(a, b) => band(b.xolacerProfileId) - band(a.xolacerProfileId)
	)[0];
}

/**
 * The Xolacer to offer at a session's end or in its kindling, for builds with Chat v1. That a
 * build calls this and not `sessionSuggestion` is how the two are told apart (ADR 0019).
 */
export const sessionOffer = action({
	args: offerArgs,
	handler: async (ctx, { sessionId }): Promise<Suggestion | null> =>
		await offerFor(ctx, { chatV1: true, sessionId }),
	returns: offerValidator,
});

/** @deprecated Call `sessionOffer`. */
// DEPRECATED(remove-after: app >= first version with Chat v1): builds on Stream call this; moved to sessionOffer.
export const sessionSuggestion = action({
	args: offerArgs,
	handler: async (ctx, { sessionId }): Promise<Suggestion | null> =>
		await offerFor(ctx, { chatV1: false, sessionId }),
	returns: offerValidator,
});

async function logSearch(
	ctx: ActionCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	candidates: Suggestion[],
	search: "ran" | "failed" | "skipped",
	topScore?: number
) {
	await posthog.capture(ctx, {
		distinctId: emotionalProfileId,
		event: "xolacer_suggestion_ranked",
		properties: {
			candidates: candidates.length,
			fallback:
				search !== "ran" ||
				topScore === undefined ||
				topScore < SIMILARITY_FLOOR.xolacer,
			search,
			topScore,
		},
	});
}
