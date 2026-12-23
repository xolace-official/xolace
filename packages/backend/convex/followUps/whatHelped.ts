import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { mutation, type QueryCtx, query } from "../_generated/server";
import { triedFromOffer } from "../kits/experimentCard";
import { shownTools } from "../kits/installItems";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import {
	askedOf,
	NOTE_MAX_CHARS,
	noteMayTeach,
	queueNote,
} from "../memory/checkInNote";
import { forgetItems } from "../memory/forget";
import {
	anchoredTool,
	type MemoryAccess,
	memoryAccess,
	memorySetting,
	reachableItem,
	toolsToOffer,
} from "../memory/gate";
import { creditAgain, creditMayMove } from "../memory/tools";
import {
	type AnchorAnswer,
	anchorAnswerValidator,
	answersTaken,
	creditsAnchoredTool,
} from "./anchors";
import { ownCard, toolAccess } from "./nextStep";
import { resolveCardCore } from "./resolve";
import { heldAnchor } from "./rewrite";

const HELPED_CHOICES = 4;

const GOOD = new Set(["lighter", "processed"]);

/** A tool offered as a choice: its name, said to them. */
const choiceValidator = v.object({
	id: v.id("memory_items"),
	name: v.string(),
});

/** What memory adds to What helped?; null keeps today's. */
export const whatHelpedValidator = v.object({
	/**
	 * What was kept from their words, while a reader may still hold it: the
	 * tool's name when a tool was kept. Absent until something is kept.
	 */
	kept: v.optional(v.object({ name: v.optional(v.string()) })),
	/** Their own words sent now go to memory (else they're only saved). */
	learns: v.boolean(),
	/** The tool they picked, while it is still theirs to offer. */
	picked: v.optional(choiceValidator),
	/** Their words were sent: Something else… is done. */
	told: v.boolean(),
	tools: v.array(choiceValidator),
});

async function choicesFor(
	ctx: QueryCtx,
	access: MemoryAccess,
	card: Doc<"follow_up_cards">,
	now: number
): Promise<{ id: Id<"memory_items">; name: string }[]> {
	if (
		creditsAnchoredTool(card.anchorKind) ||
		!(await creditMayMove(ctx, card._id))
	) {
		return [];
	}
	const tools = await shownTools(
		ctx,
		await toolsToOffer(ctx, access, card.fittingTools ?? [], now)
	);
	const choices: { id: Id<"memory_items">; name: string }[] = [];
	for (const { tool: t } of tools) {
		if (choices.length === HELPED_CHOICES) {
			break;
		}
		// One tried from an offer is its own check-in's to ask about (#1252).
		if (t.tool?.name && !(await triedFromOffer(ctx, t))) {
			choices.push({ id: t._id, name: t.tool.name });
		}
	}
	return choices;
}

async function readingOf(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	answer: AnchorAnswer,
	now: number
): Promise<string | undefined> {
	const anchor = await heldAnchor(ctx, card, now);
	const taken = anchor.kind === "mirror" ? anchor.answers : answersTaken(card);
	return taken.find((a) => a.answer === answer)?.response;
}

/**
 * What memory adds to What helped? after this answer to one of the
 * caller's check-ins, or null: today's. Asked as soon as they answer,
 * before or after the answer is saved, and watched after: the pick and
 * what their words kept show here once they land.
 */
export const get = query({
	args: {
		answer: anchorAnswerValidator,
		cardId: v.id("follow_up_cards"),
		now: queryNowArg,
	},
	handler: async (ctx, { answer, cardId, ...args }) => {
		const now = clientNow(args.now);
		const owned = await ownCard(ctx, cardId);
		// Moved (#1249): every answer there is refused, so nothing is offered
		// to pick. Any other closed card the app may still answer.
		const card = owned?.movedAt === undefined ? owned : null;
		const reading = card && (await readingOf(ctx, card, answer, now));
		const access =
			card && reading && GOOD.has(reading) ? await toolAccess(ctx, card) : null;
		if (!(card && access)) {
			return null;
		}
		const tools = await choicesFor(ctx, access, card, now);
		const learns = await noteMayTeach(ctx, card);
		if (!(learns || tools.length > 0)) {
			return null;
		}
		const pick = card.helpedPick
			? await anchoredTool(ctx, access, card.helpedPick.itemId, now)
			: null;
		const kept: Doc<"memory_items">[] = [];
		for (const id of card.helpedNote?.kept ?? []) {
			const item = await reachableItem(ctx, access, id, now);
			if (item) {
				kept.push(item);
			}
		}
		const keptName = kept.find((i) => i.tool?.name)?.tool?.name;
		return {
			learns,
			told: card.helpedNote !== undefined,
			tools,
			...(pick?.tool?.name
				? { picked: { id: pick._id, name: pick.tool.name } }
				: {}),
			...(kept.length > 0 ? { kept: keptName ? { name: keptName } : {} } : {}),
		};
	},
	returns: v.union(whatHelpedValidator, v.null()),
});

/**
 * A What helped? pick on one of the caller's answered check-ins: the
 * answer credits exactly that tool. One pick at a time (`undoPick` frees
 * it); the same pick again changes nothing. `refused` unless the answer
 * reads as good and the tool is one What helped? offers them now.
 */
export const pick = mutation({
	args: { cardId: v.id("follow_up_cards"), toolId: v.id("memory_items") },
	handler: async (ctx, { cardId, toolId }) => {
		const card = await ownCard(ctx, cardId);
		const answered =
			card?.status === "resolved" && GOOD.has(card.userResponse ?? "");
		const access = card && answered ? await toolAccess(ctx, card) : null;
		if (!(card && access)) {
			return "refused" as const;
		}
		const now = Date.now();
		const tool = await anchoredTool(ctx, access, toolId, now);
		const offered = await choicesFor(ctx, access, card, now);
		if (!(tool && offered.some((c) => c.id === tool._id))) {
			return "refused" as const;
		}
		if (card.helpedPick) {
			const already = await anchoredTool(
				ctx,
				access,
				card.helpedPick.itemId,
				now
			);
			return already?._id === tool._id
				? ("picked" as const)
				: ("refused" as const);
		}
		await ctx.db.patch("follow_up_cards", card._id, {
			helpedPick: { at: now, itemId: tool._id },
		});
		await creditAgain(ctx, card._id);
		return "picked" as const;
	},
	returns: v.union(v.literal("picked"), v.literal("refused")),
});

/**
 * Undo a What helped? pick: the credit goes back to the guess it replaced,
 * while a reader may still hold that tool. The card keeps which pick was
 * undone (`helpedPickUndone`) for the admin memory view, only while
 * memory is on: with it off, Undo still clears the pick and keeps nothing.
 */
export const undoPick = mutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ownCard(ctx, cardId);
		if (card?.helpedPick) {
			const { personalMemory } = await memorySetting(
				ctx,
				card.emotionalProfileId
			);
			await ctx.db.patch("follow_up_cards", card._id, {
				helpedPick: undefined,
				...(personalMemory && {
					helpedPickUndone: { at: Date.now(), itemId: card.helpedPick.itemId },
				}),
			});
			await creditAgain(ctx, card._id);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Something else…: their own words on one of their answered check-ins,
 * saved as its "what helped?" (with the share-anonymously flag, as
 * `followUpResponses.record` saves them) and, once per check-in, sent to
 * memory as told (`learning`). Only saved (`saved`) when memory may not
 * learn from this check-in. `refused` for an empty note, a check-in not
 * theirs or not answered, or words already sent. Words over
 * `NOTE_MAX_CHARS` throw `reflection_too_long`.
 */
export const tell = mutation({
	args: {
		cardId: v.id("follow_up_cards"),
		shareRequested: v.boolean(),
		text: v.string(),
	},
	handler: async (ctx, { cardId, shareRequested, text }) => {
		const words = text.trim();
		if (words.length > NOTE_MAX_CHARS) {
			throw new ConvexError({
				code: "reflection_too_long",
				message: `What helped exceeds ${NOTE_MAX_CHARS} characters`,
			});
		}
		const card = await ownCard(ctx, cardId);
		if (!(words && card?.status === "resolved" && !card.helpedNote)) {
			return "refused" as const;
		}
		const saved = await resolveCardCore(ctx, {
			cardId,
			details: { reflectionText: words, shareRequested },
			profileId: card.emotionalProfileId,
			source: "app",
		});
		if (saved !== "accepted") {
			return "refused" as const;
		}
		const memory = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		if (
			!(
				memory.personalMemory &&
				askedOf(card) &&
				(await noteMayTeach(ctx, card))
			)
		) {
			return "saved" as const;
		}
		const at = Date.now();
		await ctx.db.patch("follow_up_cards", card._id, { helpedNote: { at } });
		await queueNote(ctx, card._id, at);
		return "learning" as const;
	},
	returns: v.union(
		v.literal("learning"),
		v.literal("saved"),
		v.literal("refused")
	),
});

/**
 * Undo "I'll remember that…": forget exactly what their words on this
 * check-in kept, as What Xolace remembers forgets (undoable there for its
 * window). `gone` when none of it is held any more.
 */
export const forgetTold = mutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const { profile } = await requireAuth(ctx);
		const card = await ownCard(ctx, cardId);
		const access = await memoryAccess(ctx, profile._id, "rememberScreen");
		const now = Date.now();
		const items: Doc<"memory_items">[] = [];
		for (const id of card?.helpedNote?.kept ?? []) {
			const item = await reachableItem(ctx, access, id, now);
			if (item) {
				items.push(item);
			}
		}
		if (items.length === 0) {
			return "gone" as const;
		}
		await forgetItems(
			ctx,
			profile._id,
			items,
			items.map((i) => i.text).join(" ")
		);
		return "forgotten" as const;
	},
	returns: v.union(v.literal("forgotten"), v.literal("gone")),
});
