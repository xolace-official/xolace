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
import { type ShownTool, shownTool } from "../kits/installItems";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import {
	anchoredTool,
	cardRecitable,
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
import { sessionOfCard } from "./cardSession";
import { heldAnchor } from "./rewrite";

/** The tool a check-in's next step offers, as its sheet shows it. */
export const offeredToolValidator = v.object({
	/** The tool this check-in asked about: there's still time to try it. */
	askedAbout: v.boolean(),
	/** How they could tell it helped, said to them. */
	howToTell: v.optional(v.string()),
	id: v.id("memory_items"),
	/**
	 * The installed kit it came from (#1250), named only on this sheet; absent
	 * for their own tool.
	 */
	kit: v.optional(v.object({ name: v.string() })),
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

const NOT_GOOD = new Set(["still_here", "heavier"]);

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

export async function toolAccess(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">
): Promise<MemoryAccess | null> {
	if (card.tier === "acute") {
		return null;
	}
	// A card without a session has no crisis session behind it.
	const session = await sessionOfCard(ctx, card);
	if (session === null || session?.safeguardLevel === "crisis") {
		return null;
	}
	const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
	return access.personalMemory ? access : null;
}

export async function ownCard(
	ctx: QueryCtx,
	cardId: Id<"follow_up_cards">
): Promise<Doc<"follow_up_cards"> | null> {
	const { profile } = await requireAuth(ctx);
	const card = await ctx.db.get("follow_up_cards", cardId);
	return card?.emotionalProfileId === profile._id ? card : null;
}

/**
 * The first offered tool the sheet may show, passing over the one just asked
 * about (`skip`); each kit tool's kit is read only this far. Null when none
 * may show at all, `shown` absent when only the skipped one may.
 */
async function firstShown(
	ctx: QueryCtx,
	offered: Doc<"memory_items">[],
	skip: Id<"memory_items"> | null
): Promise<{ shown?: ShownTool } | null> {
	let anyShown = false;
	for (const offer of offered) {
		const shown = await shownTool(ctx, offer);
		anyShown ||= shown !== null;
		if (shown && offer._id !== skip) {
			return { shown };
		}
	}
	return anyShown ? {} : null;
}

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
	const askedTool = asked ? await anchoredTool(ctx, access, asked, now) : null;
	const again = asked !== null && answer === "didnt_get_to_it";
	const fitting = card.fittingTools ?? [];
	const offered = await toolsToOffer(
		ctx,
		access,
		again && asked ? [asked, ...fitting] : fitting,
		now
	);
	const found = await firstShown(
		ctx,
		offered,
		again ? null : (askedTool?._id ?? null)
	);
	if (found === null) {
		return null;
	}
	const tool = found.shown?.tool;
	if (!tool?.tool) {
		return {};
	}
	return {
		tool: {
			askedAbout: tool._id === askedTool?._id,
			id: tool._id,
			...(found.shown?.kit ? { kit: { name: found.shown.kit } } : {}),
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

export const fitInput = internalQuery({
	args: { cardId: v.id("follow_up_cards"), now: queryNowArg },
	handler: async (ctx, { cardId, ...args }) => {
		const now = clientNow(args.now);
		const card = await ctx.db.get("follow_up_cards", cardId);
		const access = card && (await toolAccess(ctx, card));
		const session = card && (await sessionOfCard(ctx, card));
		const tools = access && (await toolsToOffer(ctx, access, [], now));
		if (!(card && access && session !== null && tools?.length)) {
			return null;
		}
		// A card without a session has no mirror: its question and text fit.
		const mirror =
			session &&
			recitable(access, session) &&
			session.confirmationState !== "gave_up"
				? session.mirrorText
				: undefined;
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
	const session = await sessionOfCard(ctx, card);
	const told =
		session === undefined
			? await cardRecitable(ctx, access, card)
			: Boolean(session && recitable(access, session));
	if (!told) {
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
