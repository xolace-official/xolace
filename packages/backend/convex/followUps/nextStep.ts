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
import {
	type KitItemOffer,
	kitItemOffer,
	kitItemOfferValidator,
	momentOf,
	type OfferSource,
} from "../kits/stressExperiment";
import type { ExperimentMoment } from "../kits/validators";
import { requireAuth } from "../lib/auth";
import { clientNow, hourlyNow, queryNowArg } from "../lib/queryClock";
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
import { isKitTool } from "../memory/kitTools";
import { markToolUsed } from "../memory/tools";
import {
	type Anchor,
	type AnchorAnswer,
	anchorAnswerValidator,
	anchorOf,
	answeredByFeeling,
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
	/**
	 * One kit item to try, only for a build that asked (`canShowKitItem`,
	 * #1251): it takes the tool's row. The app says it was shown
	 * (`kits.experimentCard.shown`).
	 */
	kitItem: v.optional(kitItemOfferValidator),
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
	const anchor =
		taken.some((a) => a.answer === answer) && !answeredByFeeling(card)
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

const readsStill =
	(given: AnchorAnswer) =>
	({ answer, response }: Anchor["answers"][number]) =>
		answer === given && response === "still_here";

/** Of these tools, the ones that fit: `toolsToOffer` lists the rest after them. */
async function fittingOf(
	ctx: QueryCtx,
	access: MemoryAccess,
	tools: Doc<"memory_items">[],
	{ fitting, now }: { fitting: Id<"memory_items">[]; now: number }
): Promise<Doc<"memory_items">[]> {
	const held = new Set<Id<"memory_items">>();
	for (const id of fitting) {
		const tool = await anchoredTool(ctx, access, id, now);
		if (tool) {
			held.add(tool._id);
		}
	}
	return tools.filter((t) => held.has(t._id));
}

/** The kit item a check-in's next step offers, of `ranked` those that fit it. */
export async function kitItemHere(
	ctx: QueryCtx,
	access: MemoryAccess,
	at: { moment: ExperimentMoment; source: OfferSource },
	tools: {
		fitting: Id<"memory_items">[];
		now: number;
		ranked: Doc<"memory_items">[];
	}
): Promise<KitItemOffer | null> {
	return await kitItemOffer(ctx, {
		...at,
		now: tools.now,
		profileId: access.profileId,
		ranked: await fittingOf(ctx, access, tools.ranked, tools),
	});
}

const asOffered = (
	{ _id, quote }: Doc<"memory_items">,
	{
		howToTell,
		name,
		steps,
		whenToUse,
	}: NonNullable<Doc<"memory_items">["tool"]>,
	{ askedTool }: { askedTool?: Id<"memory_items"> }
): Infer<typeof offeredToolValidator> => ({
	askedAbout: _id === askedTool,
	id: _id,
	steps,
	whenToUse,
	...(howToTell ? { howToTell } : {}),
	...(name ? { name } : {}),
	...(quote ? { quote } : {}),
});

export async function memoryNextStep(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	answer: AnchorAnswer,
	now: number,
	{ canShowKitItem = false }: { canShowKitItem?: boolean } = {}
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
	const ranked = await toolsToOffer(
		ctx,
		access,
		again && asked ? [asked, ...fitting] : fitting,
		now
	);
	// The tool row is their own unless the app can show a kit item, and one may
	// be offered unasked (#1195). Its holds run on the server's clock, as when it's
	// shown: a fast phone mustn't end one early.
	const kitItem =
		canShowKitItem && !again && anchor.answers.some(readsStill(answer))
			? await kitItemHere(
					ctx,
					access,
					{
						moment: momentOf(card),
						source: {
							card,
							session: (await sessionOfCard(ctx, card)) ?? undefined,
						},
					},
					{
						fitting,
						now: hourlyNow(now),
						ranked: ranked.filter((t) => t._id !== askedTool?._id),
					}
				)
			: null;
	const offered = kitItem ? { kitItem } : {};
	const tools = ranked.filter((t) => !isKitTool(t));
	if (tools.length === 0) {
		return kitItem ? offered : null;
	}
	const tool = again ? tools[0] : tools.find((t) => t._id !== askedTool?._id);
	return tool?.tool
		? {
				...offered,
				tool: asOffered(tool, tool.tool, { askedTool: askedTool?._id }),
			}
		: offered;
}

/**
 * What memory adds to the next step after this answer to one of the
 * caller's check-ins, or null: today's steps. Asked as soon as they answer,
 * before or after the answer is saved.
 */
export const get = query({
	args: {
		answer: anchorAnswerValidator,
		/** This build draws a `kitItem` and says when it's shown (#1251). */
		canShowKitItem: v.optional(v.literal(true)),
		cardId: v.id("follow_up_cards"),
		now: queryNowArg,
	},
	handler: async (ctx, { answer, canShowKitItem, cardId, now }) => {
		const card = await ownCard(ctx, cardId);
		return card
			? await memoryNextStep(ctx, card, answer, clientNow(now), {
					canShowKitItem,
				})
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

/** What a check-in is fitted to: its question, and its mirror or its own words. */
export async function fitText(
	ctx: QueryCtx,
	access: MemoryAccess,
	{
		card,
		session,
	}: {
		card: Parameters<typeof heldAnchor>[1];
		session?: Doc<"sessions">;
	},
	now: number
): Promise<string> {
	// A card without a session has no mirror: its question and text fit.
	const mirror =
		session &&
		recitable(access, session) &&
		session.confirmationState !== "gave_up"
			? session.mirrorText
			: undefined;
	const anchor = await heldAnchor(ctx, card, now);
	const question = anchor.kind === "mirror" ? undefined : anchor.question;
	return [question, mirror ?? card.cardText]
		.filter((line): line is string => Boolean(line))
		.join("\n");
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
		return { access, text: await fitText(ctx, access, { card, session }, now) };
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
