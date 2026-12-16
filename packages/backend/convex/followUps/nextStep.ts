/**
 * The check-in's next step (#1108): after a not-good answer, what to do next
 * comes from the user's own memory, read through the gate.
 *
 * Not good: an answer that reads as still sitting with it or heavier
 * (`ANCHOR_RULES`' responses), never one that reads as nothing (It got
 * moved). A feeling answer on an anchored card (Telegram before the reveal,
 * an older build) gets the mirror's next step. The tool offered is a told
 * one (they said it helped, or confirmed it), never an inferred or declined
 * one, ranked by the card's `fittingTools` (fit with what the check-in is
 * about, times the weight their answers moved), else by weight. `fit` embeds
 * the anchor question (only while `heldAnchor` holds it) and the mirror
 * once, queued by `markShown`, and records as `follow_up_fit`. On a tool
 * check-in, Didn't get to it offers that tool again (`askedAbout`: there's
 * still time to try it), and Not this time the next best one: offering
 * again what just didn't help would not be listening. When that tool is
 * their only one, `get` returns `{}` (no `tool`) and Talk it through leads.
 *
 * None for an acute check-in or a crisis session, with memory off, or when
 * they have no told tool: the app keeps today's steps. Shipped builds never
 * call this and keep them too.
 *
 * I'll do it (`startTool`) sets the tool's `usedAt` and the card's
 * `toolStarted`. The next answer on another card within
 * `STARTED_TOOL_WINDOW_MS` (7 days) reaches back to it and spends it
 * (`creditedAt`) only when that tool is the one credited
 * (`memory/tools.creditAnswer`).
 *
 * Talk's `start` takes an optional `checkIn` card, which the app sends only
 * when `resolveCard` returned `accepted` (its answer, not one given
 * elsewhere first). `checkInForTalk` adds its question and the answer label
 * to the preload; `sessions.talkCheckIn` keeps the card, so each turn checks
 * again (`talk/remember.forTurn`) and drops those lines once it fails.
 *
 * Extraction gives each tool a short `tool.name` said to them; tools kept
 * before #1108 have none, and one named in a check-in's note gets no
 * `usedAt` from its session.
 */
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import {
	anchoredTool,
	fittingTools,
	type MemoryAccess,
	memoryAccess,
	memoryAccessValidator,
	memoryUnchanged,
	recitable,
	toolsToOffer,
} from "../memory/gate";
import { markToolUsed } from "../memory/tools";
import {
	type Anchor,
	type AnchorAnswer,
	anchorAnswerValidator,
	anchorOf,
	answersTaken,
	saysHowItWent,
} from "./anchors";
import { heldAnchor } from "./rewrite";

/** The tool a check-in's next step offers, as its sheet shows it. */
export const offeredToolValidator = v.object({
	/** The tool this check-in asked about: there's still time to try it. */
	askedAbout: v.boolean(),
	/** How they could tell it helped, said to them. */
	howToTell: v.optional(v.string()),
	id: v.id("memory_items"),
	/** What it is in a few words, said to them; tools kept before #1108 have none. */
	name: v.optional(v.string()),
	/** Their own words about it, from the session it was kept from. */
	quote: v.optional(v.string()),
	steps: v.array(v.string()),
	whenToUse: v.string(),
});

/**
 * What memory adds to a check-in's next step; null keeps today's steps.
 * No `tool`: they have told tools, but the one that just didn't help is all
 * there is; Talk it through and Let it out still lead.
 */
export const nextStepValidator = v.object({
	tool: v.optional(offeredToolValidator),
});
export type NextStep = Infer<typeof nextStepValidator>;

/** Responses that make an answer not good: the next step offers help. */
const NOT_GOOD = new Set(["still_here", "heavier"]);

/**
 * The anchor a check-in's answer was given to, when the answer is one it
 * takes and reads as not good, or null. Read as `resolveCardCore` reads it:
 * the held anchor, an event's answers in either version. A feeling answer
 * on an anchored card (Telegram's buttons before the reveal, an older
 * build) was given to the mirror, as `waiting.getAnswered` reads it: never
 * the anchored tool not helping.
 */
async function notGoodAnswer(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	answer: AnchorAnswer,
	now: number
): Promise<Anchor | null> {
	const held = await heldAnchor(ctx, card, now);
	const taken = held.kind === "mirror" ? held.answers : answersTaken(card);
	const anchor = taken.some((a) => a.answer === answer)
		? held
		: anchorOf({ ...card, anchorKind: undefined });
	const offered = (anchor === held ? taken : anchor.answers).find(
		(a) => a.answer === answer
	);
	return offered?.response && NOT_GOOD.has(offered.response) ? anchor : null;
}

/**
 * The gate's decision for offering a check-in tools, or null: never an
 * acute check-in or a crisis session (as `creditAnswer` never credits one),
 * and only with memory on.
 */
export async function toolAccess(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">
): Promise<MemoryAccess | null> {
	if (card.tier === "acute") {
		return null;
	}
	const session = await ctx.db.get("sessions", card.sessionId);
	if (!session || session.safeguardLevel === "crisis") {
		return null;
	}
	const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
	return access.personalMemory ? access : null;
}

/** The caller's own follow-up, or null. */
export async function ownCard(
	ctx: QueryCtx,
	cardId: Id<"follow_up_cards">
): Promise<Doc<"follow_up_cards"> | null> {
	const { profile } = await requireAuth(ctx);
	const card = await ctx.db.get("follow_up_cards", cardId);
	return card?.emotionalProfileId === profile._id ? card : null;
}

/**
 * What memory adds to the next step after this answer to a check-in, or
 * null: today's steps. The card's owner is the caller's to check. Also asked
 * by Telegram's reply to a not-good answer (#1112), which links to this step
 * in the app only when there is one.
 */
export async function memoryNextStep(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	answer: AnchorAnswer,
	now: number
): Promise<NextStep | null> {
	const anchor = await notGoodAnswer(ctx, card, answer, now);
	const access = anchor && (await toolAccess(ctx, card));
	if (!(anchor && access)) {
		return null;
	}
	const asked =
		anchor.kind === "tool" && card.anchorItemId ? card.anchorItemId : null;
	// The tool asked about, as its newest version.
	const askedTool = asked ? await anchoredTool(ctx, access, asked, now) : null;
	const again = asked !== null && answer === "didnt_get_to_it";
	const fitting = card.fittingTools ?? [];
	const tools = await toolsToOffer(
		ctx,
		access,
		again && asked ? [asked, ...fitting] : fitting,
		now
	);
	// No told tool at all: today's steps.
	if (tools.length === 0) {
		return null;
	}
	const tool = again ? tools[0] : tools.find((t) => t._id !== askedTool?._id);
	if (!tool?.tool) {
		return {};
	}
	return {
		tool: {
			askedAbout: tool._id === askedTool?._id,
			id: tool._id,
			steps: tool.tool.steps,
			whenToUse: tool.tool.whenToUse,
			...(tool.tool.howToTell ? { howToTell: tool.tool.howToTell } : {}),
			...(tool.tool.name ? { name: tool.tool.name } : {}),
			...(tool.quote ? { quote: tool.quote } : {}),
		},
	};
}

/**
 * What memory adds to the next step after this answer to one of the
 * caller's check-ins, or null: today's steps. Asked as soon as they answer,
 * before or after the answer is saved.
 */
export const get = query({
	args: {
		answer: anchorAnswerValidator,
		cardId: v.id("follow_up_cards"),
		now: queryNowArg,
	},
	handler: async (ctx, { answer, cardId, now }) => {
		const card = await ownCard(ctx, cardId);
		return card
			? await memoryNextStep(ctx, card, answer, clientNow(now))
			: null;
	},
	returns: v.union(nextStepValidator, v.null()),
});

/**
 * I'll do it, on the tool sheet of one of the caller's answered check-ins:
 * the tool is marked used now, so a later follow-up's answer credits it,
 * and the check-in keeps which one. `refused` for an acute check-in, a
 * crisis session, memory off, or a tool no longer theirs to offer.
 */
export const startTool = mutation({
	args: { cardId: v.id("follow_up_cards"), toolId: v.id("memory_items") },
	handler: async (ctx, { cardId, toolId }) => {
		const card = await ownCard(ctx, cardId);
		const access =
			card?.status === "resolved" ? await toolAccess(ctx, card) : null;
		if (!(card && access)) {
			return "refused" as const;
		}
		const now = Date.now();
		const itemId = await markToolUsed(ctx, access, toolId, now);
		if (!itemId) {
			return "refused" as const;
		}
		await ctx.db.patch("follow_up_cards", card._id, {
			toolStarted: { at: now, itemId },
		});
		return "started" as const;
	},
	returns: v.union(v.literal("started"), v.literal("refused")),
});

/**
 * Rank their tools against a check-in when it is first shown (`markShown`),
 * so its next step offers the best fit. Never for an acute check-in.
 */
export async function queueFit(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<void> {
	if (card.tier !== "acute" && card.fittingTools === undefined) {
		await ctx.scheduler.runAfter(0, internal.followUps.nextStep.fit, {
			cardId: card._id,
		});
	}
}

/**
 * What a check-in's tools are fitted against, or null when it has none to
 * rank: what it asks, and the session's mirror while a reader may recite it.
 */
export const fitInput = internalQuery({
	args: { cardId: v.id("follow_up_cards"), now: queryNowArg },
	handler: async (ctx, { cardId, ...args }) => {
		const now = clientNow(args.now);
		const card = await ctx.db.get("follow_up_cards", cardId);
		const access = card && (await toolAccess(ctx, card));
		const session = card && (await ctx.db.get("sessions", card.sessionId));
		// No told tool to rank: no search to pay for.
		const tools = access && (await toolsToOffer(ctx, access, [], now));
		if (!(card && access && session && tools?.length)) {
			return null;
		}
		const mirror =
			recitable(access, session) && session.confirmationState !== "gave_up"
				? session.mirrorText
				: undefined;
		// The question only while its anchor is still held: a forgotten item's
		// words never go to the embedder (`anchorQuestion` outlives a forget).
		const anchor = await heldAnchor(ctx, card, now);
		const question = anchor.kind === "mirror" ? undefined : anchor.question;
		const text = [question, mirror ?? card.cardText]
			.filter((line): line is string => Boolean(line))
			.join("\n");
		return { access, text };
	},
	returns: v.union(
		v.object({ access: memoryAccessValidator, text: v.string() }),
		v.null()
	),
});

/** Rank a check-in's tools (`fittingTools`) and keep the order on it. */
export const fit = internalAction({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const input = await ctx.runQuery(internal.followUps.nextStep.fitInput, {
			cardId,
			now: Date.now(),
		});
		if (!input) {
			return null;
		}
		const ids = await fittingTools(ctx, input.access, input.text);
		await ctx.runMutation(internal.followUps.nextStep.saveFit, {
			cardId,
			generation: input.access.generation,
			ids,
		});
		return null;
	},
	returns: v.null(),
});

/** Keep a check-in's ranked tools, unless memory was turned off or on since. */
export const saveFit = internalMutation({
	args: {
		cardId: v.id("follow_up_cards"),
		generation: v.number(),
		ids: v.array(v.id("memory_items")),
	},
	handler: async (ctx, { cardId, generation, ids }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (
			card &&
			(await memoryUnchanged(ctx, card.emotionalProfileId, generation))
		) {
			await ctx.db.patch("follow_up_cards", cardId, { fittingTools: ids });
		}
		return null;
	},
	returns: v.null(),
});

/**
 * What a Talk opened from one of their answered check-ins starts knowing
 * (#1108): what it asked, as they saw it, and the answer they gave, or null.
 * Nothing of an anchor no longer theirs to ask about (forgotten, corrected,
 * memory off), of an acute check-in, or of a session a reader may not
 * recite.
 */
export async function checkInForTalk(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	cardId: Id<"follow_up_cards">,
	now: number
): Promise<{ answer: string; question: string } | null> {
	const card = await ctx.db.get("follow_up_cards", cardId);
	if (
		!card ||
		card.emotionalProfileId !== profileId ||
		card.status !== "resolved" ||
		card.tier === "acute"
	) {
		return null;
	}
	const access = await memoryAccess(ctx, profileId, "talk");
	const session = await ctx.db.get("sessions", card.sessionId);
	if (!(session && recitable(access, session))) {
		return null;
	}
	const version = saysHowItWent(card.anchorKind, card.anchorAnswer)
		? "after"
		: "before";
	const anchor = await heldAnchor(ctx, card, now, version);
	const stored = card.anchorKind !== undefined && card.anchorKind !== "mirror";
	if (stored && anchor.kind === "mirror") {
		return null;
	}
	const given = card.anchorAnswer ?? card.userResponse;
	const offered = anchor.answers.find((a) => a.answer === given);
	return offered ? { answer: offered.label, question: anchor.question } : null;
}
