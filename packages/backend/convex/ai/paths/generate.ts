import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx, internalAction } from "../../_generated/server";
import { captureKindling, type NoShipReason } from "../../paths/analytics";
import type { KindlingAsk } from "../../paths/freeWeek";
import { kindlingSlotOpen } from "../../paths/settingUp";
import { embedSessionText } from "../helpers/embedSessionText";
import {
	extractTextFromResponse,
	getAnthropicClient,
	PATHS_MODEL,
	PATHS_VERSION,
	thinkingOff,
} from "../providers/anthropic";
import { type BoundParams, bindTwig, bindTwigFit } from "./bind";
import { CATALOG, CATALOG_BY_KEY } from "./catalog";
import type { GenerateContext, NotAllowed } from "./generateDb";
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

const MAX_TOKENS = 512;

interface Args extends KindlingAsk {
	emotionalProfileId: Id<"emotional_profiles">;
	sessionId: Id<"sessions">;
	settingUpAt?: number;
}

const bind = (actionType: string, ctx: GenerateContext) =>
	bindTwig(actionType, ctx.binding, ctx.tracks, ctx.entries);

/**
 * A twig type as PostHog may have it: one of ours by name, offered this time or
 * not; null for one the model made up, which is its own words.
 */
const ourActionType = (actionType: string | null) =>
	actionType !== null && CATALOG_BY_KEY.has(actionType) ? actionType : null;

async function logDrops(ctx: ActionCtx, args: Args, dropped: Dropped[]) {
	for (const drop of dropped) {
		console.error("kindling: twig dropped", {
			sessionId: args.sessionId,
			...drop,
		});
		await captureKindling(ctx, "path_twig_dropped", args.emotionalProfileId, {
			actionType: ourActionType(drop.actionType),
			reason: drop.reason,
			sessionId: args.sessionId,
		});
	}
}

async function logNoShip(
	ctx: ActionCtx,
	args: Args,
	reason: NoShipReason,
	surviving: number
) {
	console.error("kindling: no-ship", {
		reason,
		sessionId: args.sessionId,
		surviving,
	});
	await captureKindling(ctx, "path_no_ship", args.emotionalProfileId, {
		reason,
		sessionId: args.sessionId,
		surviving,
	});
}

/** A spent day or week is news; a user who simply isn't on Plus never was. */
async function logRefused(
	ctx: ActionCtx,
	args: Args,
	{ refused }: NotAllowed,
	surviving: number
) {
	if (refused !== "plus_required") {
		await logNoShip(ctx, args, refused, surviving);
	}
}

async function generate(ctx: ActionCtx, args: Args): Promise<boolean> {
	const context = await ctx.runQuery(internal.ai.paths.generateDb.getContext, {
		bought: args.bought,
		emotionalProfileId: args.emotionalProfileId,
		now: Date.now(),
		sessionId: args.sessionId,
		withFree: args.withFree,
	});
	if (!context) {
		return false;
	}
	if ("refused" in context) {
		await logRefused(ctx, args, context, 0);
		return false;
	}

	if (!(await kindlingSlotOpen(ctx, args.emotionalProfileId))) {
		await logNoShip(ctx, args, "rate_limited", 0);
		return false;
	}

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

	const written = await ctx.runMutation(internal.ai.paths.generateDb.write, {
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
	if (written === null) {
		await logNoShip(ctx, args, "rate_limited", twigs.length);
		return false;
	}
	if (typeof written === "object") {
		await logRefused(ctx, args, written, twigs.length);
		return false;
	}

	await ctx.runMutation(internal.ai.paths.notify.notifyReady, {
		emotionalProfileId: args.emotionalProfileId,
		pathId: written,
	});
	return true;
}

export const run = internalAction({
	args: {
		bought: v.optional(v.boolean()),
		emotionalProfileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
		settingUpAt: v.optional(v.number()),
		withFree: v.optional(v.boolean()),
	},
	handler: async (ctx, args) => {
		let made = false;
		try {
			made = await generate(ctx, args);
		} catch (error) {
			console.error("kindling: generation failed", {
				message: error instanceof Error ? error.message : String(error),
				sessionId: args.sessionId,
			});
		}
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
