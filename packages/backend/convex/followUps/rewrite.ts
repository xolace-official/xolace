/**
 * A follow-up's rewrite once memory has read its session (#1104, spec #1102).
 *
 * The question is written when the session completes, before extraction has
 * read it, so a follow-up (a safety one above all) is never dropped. Once
 * extraction has saved what the session told it, the follow-up is rewritten
 * once, and only while it can still change unseen: `pending` (not shown),
 * no nudge queued for it, not rewritten before, and never acute. Code picks
 * the anchor, the first rung of `ANCHOR_RUNGS` that finds one: a tool the
 * user said helped in that session (`toolToldIn`), else the person or fact
 * from it weighing most (`toldItemIn`, #1106), each told and in reach. The
 * writer reads only that, the session's mirror and the told-only memory
 * profile (the gate's `followUp` reader). The question goes in
 * `anchorQuestion`; `cardText` stays the feeling question old builds, the
 * nudge and the widget read (ADR 0005). No anchor, memory off, a writer
 * failure or a late extraction: the first text stands.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalAction,
	internalMutation,
	internalQuery,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { writeAnchorQuestion } from "../ai/followUpCard";
import {
	type AnchorQuestionContext,
	buildToldItemQuestionPrompt,
	buildToolQuestionPrompt,
} from "../ai/prompts/followUpCardWriter";
import {
	extractTextFromResponse,
	FOLLOW_UP_CARD_MODEL,
} from "../ai/providers/anthropic";
import { recordAnthropicCall } from "../memory/costLedger";
import {
	anchoredToldItem,
	anchoredTool,
	type MemoryAccess,
	memoryAccess,
	openMemory,
	toldItemIn,
	toolToldIn,
} from "../memory/gate";
import {
	type Anchor,
	anchorOf,
	type MemoryAnchorKind,
	memoryAnchorKindValidator,
} from "./anchors";

/** A question longer than this is a bad reply: the first text stands. */
const MAX_QUESTION_CHARS = 200;

/** One live card per session (`createAndStart`); this only bounds strays. */
const CARDS_PER_SESSION = 5;

/** One rung of the anchor picker: a kind of anchor, and how to find one. */
type AnchorRung = {
	kind: MemoryAnchorKind;
	/** What a session's follow-up may anchor on, or null: the next rung. */
	pick: (
		ctx: QueryCtx,
		access: MemoryAccess,
		session: Doc<"sessions">
	) => Promise<Doc<"memory_items"> | null>;
	/** The picked item while it may still be asked about, or null. */
	held: (
		ctx: QueryCtx,
		access: MemoryAccess,
		itemId: Id<"memory_items">
	) => Promise<Doc<"memory_items"> | null>;
	/** The writer's prompt for its question. */
	prompt: (ctx: AnchorQuestionContext) => { system: string; user: string };
};

/**
 * The anchor picker (spec #1102), in order: the first rung that finds an
 * item wins, else the mirror. Each kind's answers and credit sit in
 * `followUps/anchors.ts`.
 */
const ANCHOR_RUNGS: readonly AnchorRung[] = [
	{
		held: anchoredTool,
		kind: "tool",
		pick: toolToldIn,
		prompt: buildToolQuestionPrompt,
	},
	{
		held: anchoredToldItem,
		kind: "told_item",
		pick: toldItemIn,
		prompt: buildToldItemQuestionPrompt,
	},
];

const rungOf = (kind: MemoryAnchorKind) =>
	ANCHOR_RUNGS.find((r) => r.kind === kind);

/** Whether a follow-up's words may still change before the user sees any. */
async function rewritable(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">
): Promise<boolean> {
	if (
		card.status !== "pending" ||
		card.tier === "acute" ||
		card.anchorKind !== undefined
	) {
		return false;
	}
	// Any nudge, even one still waiting on a quiet window: its words are the
	// card's, and the app must ask what the push asked.
	const nudged = await ctx.db
		.query("outreach")
		.withIndex("by_follow_up", (q) => q.eq("followUpId", card._id))
		.first();
	return nudged === null;
}

/** The session's follow-up while it may still be rewritten, or null. */
async function rewritableCard(
	ctx: QueryCtx,
	sessionId: Id<"sessions">
): Promise<Doc<"follow_up_cards"> | null> {
	const cards = await ctx.db
		.query("follow_up_cards")
		.withIndex("by_session", (q) => q.eq("sessionId", sessionId))
		.take(CARDS_PER_SESSION);
	for (const card of cards) {
		if (await rewritable(ctx, card)) {
			return card;
		}
	}
	return null;
}

/**
 * Queue the rewrite of a session's follow-up, when it may still change:
 * called once extraction has saved what the session told memory
 * (`memory/items.saveItems`), and when a follow-up starts after that.
 */
export async function queueRewrite(
	ctx: MutationCtx,
	sessionId: Id<"sessions">
): Promise<void> {
	if (await rewritableCard(ctx, sessionId)) {
		await ctx.scheduler.runAfter(0, internal.followUps.rewrite.rewrite, {
			sessionId,
		});
	}
}

const rewriteInputValidator = v.object({
	cardId: v.id("follow_up_cards"),
	/** The anchored item as memory keeps it. */
	item: v.string(),
	itemId: v.id("memory_items"),
	kind: memoryAnchorKindValidator,
	memoryProfile: v.union(v.string(), v.null()),
	mirrorText: v.union(v.string(), v.null()),
	profileId: v.id("emotional_profiles"),
	quote: v.union(v.string(), v.null()),
});

/** What the writer may read for a session's follow-up, or null: no rewrite. */
export const rewriteInput = internalQuery({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const card = await rewritableCard(ctx, sessionId);
		const session = await ctx.db.get("sessions", sessionId);
		if (!(card && session)) {
			return null;
		}
		const memory = await openMemory(ctx, card.emotionalProfileId, "followUp");
		let picked: { item: Doc<"memory_items">; kind: MemoryAnchorKind } | null =
			null;
		for (const rung of ANCHOR_RUNGS) {
			const item = await rung.pick(ctx, memory.access, session);
			if (item) {
				picked = { item, kind: rung.kind };
				break;
			}
		}
		if (!picked) {
			return null;
		}
		return {
			cardId: card._id,
			item: picked.item.text,
			itemId: picked.item._id,
			kind: picked.kind,
			memoryProfile: memory.profile,
			// gave_up sessions have no landed mirror.
			mirrorText:
				session.confirmationState === "gave_up"
					? null
					: (session.mirrorText ?? null),
			profileId: card.emotionalProfileId,
			quote: picked.item.quote ?? null,
		};
	},
	returns: v.union(rewriteInputValidator, v.null()),
});

/**
 * Rewrite a session's follow-up around its anchor. One writer call, recorded
 * in the memory cost ledger; anything unusable keeps the first text.
 */
export const rewrite = internalAction({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const input = await ctx.runQuery(internal.followUps.rewrite.rewriteInput, {
			sessionId,
		});
		const rung = input && rungOf(input.kind);
		if (!(input && rung)) {
			return null;
		}
		let question: string;
		try {
			const startedAt = Date.now();
			const response = await writeAnchorQuestion(rung.prompt(input));
			await recordAnthropicCall(ctx, {
				feature: "follow_up_anchor",
				model: FOLLOW_UP_CARD_MODEL,
				profileId: input.profileId,
				response,
				startedAt,
			});
			question = extractTextFromResponse(response)
				.trim()
				.replace(/^["']|["']$/g, "");
		} catch (err) {
			console.error("[followUpRewrite] writer failed; first text stands", {
				message: err instanceof Error ? err.message : String(err),
				sessionId,
			});
			return null;
		}
		if (!question || question.length > MAX_QUESTION_CHARS) {
			return null;
		}
		await ctx.runMutation(internal.followUps.rewrite.anchorOnItem, {
			cardId: input.cardId,
			itemId: input.itemId,
			kind: input.kind,
			question,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Anchor a follow-up on its item, if it still may change (rechecked here: a
 * nudge, a return or a showing may have come while the writer wrote) and the
 * item is still theirs to ask about.
 */
export const anchorOnItem = internalMutation({
	args: {
		cardId: v.id("follow_up_cards"),
		itemId: v.id("memory_items"),
		kind: memoryAnchorKindValidator,
		question: v.string(),
	},
	handler: async (ctx, { cardId, itemId, kind, question }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		const rung = rungOf(kind);
		if (!(card && rung && (await rewritable(ctx, card)))) {
			return null;
		}
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		// The very version the writer read: a correction while it wrote makes
		// its question about words the user has since changed.
		const held = await rung.held(ctx, access, itemId);
		if (held?._id !== itemId) {
			return null;
		}
		await ctx.db.patch("follow_up_cards", cardId, {
			anchorItemId: itemId,
			anchorKind: kind,
			anchorQuestion: question,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * What a follow-up asks and offers, as its user may see it now: its stored
 * anchor while the item it rests on is still theirs to ask about (in reach,
 * not forgotten, not corrected since, memory on), else its mirror, as `cardText` asks it. Every
 * reader that shows or resolves an anchor goes through this, so a forgotten
 * person or tool is never named again.
 */
export async function heldAnchor(
	ctx: QueryCtx,
	card: Pick<
		Doc<"follow_up_cards">,
		| "anchorItemId"
		| "anchorKind"
		| "anchorQuestion"
		| "cardText"
		| "emotionalProfileId"
		| "tier"
	>
): Promise<Anchor> {
	const kind = card.anchorKind;
	if (kind && kind !== "mirror" && card.anchorItemId) {
		const rung = rungOf(kind);
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		// The very version its question was written from, as `anchorOnItem`
		// checks: a correction since makes the question about words they changed.
		const held = rung && (await rung.held(ctx, access, card.anchorItemId));
		if (held?._id === card.anchorItemId) {
			return anchorOf(card);
		}
	}
	return anchorOf({ ...card, anchorKind: undefined });
}
