import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx, internalAction } from "../../_generated/server";
import { kindlingSlotOpen } from "../../paths/settingUp";
import { posthog } from "../../posthog";
import { embedSessionText } from "../helpers/embedSessionText";
import {
	extractTextFromResponse,
	getAnthropicClient,
	PATHS_MODEL,
	PATHS_VERSION,
	thinkingOff,
} from "../providers/anthropic";
import { type BoundParams, bindTwig, bindTwigFit } from "./bind";
import { CATALOG } from "./catalog";
import type { GenerateContext } from "./generateDb";
import { withhold } from "./history";
import {
	buildPathsPrompt,
	type Dropped,
	MIN_TWIGS,
	type PickedTwig,
	parsePathsResponse,
} from "./prompt";
import { readCandidates } from "./readSearch";
import { scoreTracks } from "./trackSearch";
import { isTryThis } from "./tryThis";

/**
 * Kindling generation entry point (docs/paths-v1.md §2.2, §5; ADR 0010; #331).
 *
 * Scheduled as a sibling from `finalizeCompletion` on the genuine
 * `completeSession` route only. Off the critical path and best-effort: every
 * failure is logged, nothing is thrown, the session never waits on it.
 *
 * One standalone Haiku call, no tool loop: the model picks 3–4 action TYPES
 * from the catalog and writes a `why` line each. Twigs that fail validation
 * or binding are dropped, never retried; fewer than MIN_TWIGS survivors means
 * no `paths` row at all — never a synthetic default.
 *
 * The premium gate and the `supportNeed` gate live in `generateDb.getContext`
 * (a null context is a silent no-op — no log noise, no compute, ADR 0009).
 *
 * No "use node": the Anthropic SDK is fetch-based.
 */

const MAX_TOKENS = 512;

interface Args {
	emotionalProfileId: Id<"emotional_profiles">;
	sessionId: Id<"sessions">;
	/** Set when `queueKindling` marked the session as setting up (paths/settingUp.ts). */
	settingUpAt?: number;
}

/**
 * Null = unbindable: the type is neither offered to the model nor persisted,
 * so no `path_steps` row ever lands that a reader cannot resolve.
 */
const bind = (actionType: string, ctx: GenerateContext) =>
	bindTwig(actionType, ctx.binding, ctx.tracks, ctx.entries);

async function logDrops(ctx: ActionCtx, args: Args, dropped: Dropped[]) {
	for (const drop of dropped) {
		console.error("kindling: twig dropped", {
			sessionId: args.sessionId,
			...drop,
		});
		await posthog.capture(ctx, {
			distinctId: args.emotionalProfileId,
			event: "path_twig_dropped",
			properties: { sessionId: args.sessionId, ...drop },
		});
	}
}

async function logNoShip(
	ctx: ActionCtx,
	args: Args,
	reason: string,
	surviving: number
) {
	console.error("kindling: no-ship", {
		reason,
		sessionId: args.sessionId,
		surviving,
	});
	await posthog.capture(ctx, {
		distinctId: args.emotionalProfileId,
		event: "path_no_ship",
		properties: { reason, sessionId: args.sessionId, surviving },
	});
}

/** True once a kindling landed; false on every exit that made none. */
async function generate(ctx: ActionCtx, args: Args): Promise<boolean> {
	const context = await ctx.runQuery(internal.ai.paths.generateDb.getContext, {
		emotionalProfileId: args.emotionalProfileId,
		now: Date.now(),
		sessionId: args.sessionId,
	});
	if (!context) {
		return false;
	}

	// One kindling per profile per day. `check` here so a spent slot skips
	// the model call; the slot is only consumed (`limit`) once there is
	// something to write — a provider error or a no-ship must not burn the
	// day's single chance. The same check `queueKindling` makes before it says
	// "setting up".
	if (!(await kindlingSlotOpen(ctx, args.emotionalProfileId))) {
		await logNoShip(ctx, args, "rate_limited", 0);
		return false;
	}

	// Tonight's text, embedded at most once, only when a search needs it, and
	// never stored (ADR 0021): the read twig's candidates in meaning (#568)
	// before `bind` ever runs, the picked tracks' (#572) once the model chose.
	const text = context.sessionText;
	let embedded: Promise<number[] | null> | undefined;
	const vector = () => {
		embedded ??= text === null ? Promise.resolve(null) : embedSessionText(text);
		return embedded;
	};
	const readVector =
		context.readsAllowed && text !== null ? await vector() : undefined;
	const reads = await readCandidates(
		ctx,
		args.emotionalProfileId,
		args.sessionId,
		readVector,
		context.entries
	);
	context.entries = reads.entries;

	// Offer only what fits this grade and can bind for this session, less any
	// type they keep passing on (never below MAX_TWIGS, #565). No advice after
	// a session safeguard flagged at any level (#567).
	const { safeguardLevel, supportNeed } = context.understanding;
	const flagged = safeguardLevel !== undefined && safeguardLevel !== "none";
	const bindable = CATALOG.filter(
		(c) =>
			c.supportNeedFit.includes(supportNeed as "light" | "active") &&
			!(flagged && isTryThis(c.actionType)) &&
			bind(c.actionType, context) !== null
	);
	const { catalog, withheld } = withhold(
		bindable,
		context.history.skippedTwice
	);
	const prompt = buildPathsPrompt({
		catalog,
		compounding: context.compounding,
		history: context.history.kinds,
		profile: context.profile,
		tier: "plus",
		understanding: context.understanding,
	});
	const response = await getAnthropicClient().messages.create({
		max_tokens: MAX_TOKENS,
		messages: [{ content: prompt.user, role: "user" }],
		model: PATHS_MODEL,
		system: prompt.system,
		thinking: thinkingOff(PATHS_MODEL),
	});

	const { twigs: picked, dropped } = parsePathsResponse(
		extractTextFromResponse(response),
		catalog
	);
	const scored = await scoreTracks(
		ctx,
		vector,
		picked.map((t) => t.actionType),
		context.tracks,
		args.sessionId
	);
	context.tracks = scored.tracks;
	const twigs: (PickedTwig & {
		params: BoundParams;
		looseMatch?: boolean;
		looseScore?: number;
	})[] = [];
	for (const twig of picked) {
		const fit = bindTwigFit(
			twig.actionType,
			context.binding,
			context.tracks,
			context.entries
		);
		if (fit) {
			// A loose music match lets Kindling offer to make a piece (#1010),
			// with how close its best track came, for the offer's analytics (#1011).
			const looseScore = fit.loose
				? scored.logs.find((log) => log.actionType === twig.actionType)
						?.topScore
				: undefined;
			twigs.push({
				...twig,
				params: fit.params,
				...(fit.loose && { looseMatch: true }),
				...(looseScore !== undefined && { looseScore }),
			});
		} else {
			dropped.push({ actionType: twig.actionType, reason: "unbindable" });
		}
	}
	await logDrops(ctx, args, dropped);

	if (twigs.length < MIN_TWIGS) {
		await logNoShip(ctx, args, "fewer_than_min_twigs", twigs.length);
		return false;
	}

	// The slot is consumed inside `write`, in the same transaction as the
	// rows: a failed write rolls the limit back too, so the day's chance is
	// never burned on a kindling that did not land. It also ends the session's
	// "setting up" in that transaction.
	const pathId = await ctx.runMutation(internal.ai.paths.generateDb.write, {
		...args,
		completionTokens: response.usage.output_tokens,
		historyKinds: context.history.kinds.map((k) => k.actionType),
		model: PATHS_MODEL,
		modelVersion: PATHS_VERSION,
		promptTokens: response.usage.input_tokens,
		readFallback: reads.fallback,
		readSearch: reads.search,
		readTopScore: reads.topScore,
		semanticProfileId: context.semanticProfileId,
		trackSearch: scored.logs,
		twigs: twigs.map((t, i) => ({ ...t, order: i + 1 })),
		withheld,
	});
	if (pathId === null) {
		await logNoShip(ctx, args, "rate_limited", twigs.length);
		return false;
	}

	// Fires only now — after the kindling is written (docs/paths-v1.md §10).
	// There is no "your kindling is being generated" notification.
	await ctx.runMutation(internal.ai.paths.notify.notifyReady, {
		emotionalProfileId: args.emotionalProfileId,
		pathId,
	});
	return true;
}

export const run = internalAction({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
		/**
		 * The session's `kindlingSettingUpAt`, when `queueKindling` set one.
		 * Optional: runs queued before B13, and ones that never said "setting
		 * up", carry none and clear nothing.
		 */
		settingUpAt: v.optional(v.number()),
	},
	handler: async (ctx, args) => {
		// Every read, gate and model call sits before the single write mutation,
		// so a caught throw leaves either a whole kindling or none — never a
		// replaced previous with no successor.
		let made = false;
		try {
			made = await generate(ctx, args);
		} catch (error) {
			console.error("kindling: generation failed", {
				message: error instanceof Error ? error.message : String(error),
				sessionId: args.sessionId,
			});
		}
		// No kindling came of it: end "setting up" now rather than at the
		// backstop. A landed kindling already cleared it inside `write`.
		if (!made && args.settingUpAt !== undefined) {
			await ctx.runMutation(internal.paths.settingUp.clear, {
				sessionId: args.sessionId,
				settingUpAt: args.settingUpAt,
			});
		}
		return null;
	},
	returns: v.null(),
});
