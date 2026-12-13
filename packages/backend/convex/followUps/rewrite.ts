/**
 * A follow-up's rewrite once memory has read its session (#1104, spec #1102).
 *
 * The question is written when the session completes, before extraction has
 * read it, so a follow-up (a safety one above all) is never dropped. Once
 * extraction has saved what the session told it, the follow-up is rewritten
 * once, and only while it can still change unseen: `pending` (not shown),
 * no nudge queued for it, not rewritten before, and never acute. Code picks
 * the anchor: a tool the user said helped in that session (`toolToldIn`),
 * told and in reach. The writer reads only that, the session's mirror and
 * the told-only memory profile (the gate's `followUp` reader). The question
 * goes in `anchorQuestion`; `cardText` stays the feeling question old
 * builds, the nudge and the widget read (ADR 0005). No tool, memory off, a
 * writer failure or a late extraction: the first text stands.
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
import { buildToolQuestionPrompt } from "../ai/prompts/followUpCardWriter";
import {
	extractTextFromResponse,
	FOLLOW_UP_CARD_MODEL,
} from "../ai/providers/anthropic";
import { recordAnthropicCall } from "../memory/costLedger";
import {
	anchoredTool,
	memoryAccess,
	openMemory,
	toolToldIn,
} from "../memory/gate";

/** A question longer than this is a bad reply: the first text stands. */
const MAX_QUESTION_CHARS = 200;

/** One live card per session (`createAndStart`); this only bounds strays. */
const CARDS_PER_SESSION = 5;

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
	itemId: v.id("memory_items"),
	memoryProfile: v.union(v.string(), v.null()),
	mirrorText: v.union(v.string(), v.null()),
	profileId: v.id("emotional_profiles"),
	quote: v.union(v.string(), v.null()),
	tool: v.string(),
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
		const tool = await toolToldIn(ctx, memory.access, session);
		if (!tool) {
			return null;
		}
		return {
			cardId: card._id,
			itemId: tool._id,
			memoryProfile: memory.profile,
			// gave_up sessions have no landed mirror.
			mirrorText:
				session.confirmationState === "gave_up"
					? null
					: (session.mirrorText ?? null),
			profileId: card.emotionalProfileId,
			quote: tool.quote ?? null,
			tool: tool.text,
		};
	},
	returns: v.union(rewriteInputValidator, v.null()),
});

/**
 * Rewrite a session's follow-up around the tool it told memory helped. One
 * writer call, recorded in the memory cost ledger; anything unusable keeps
 * the first text.
 */
export const rewrite = internalAction({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const input = await ctx.runQuery(internal.followUps.rewrite.rewriteInput, {
			sessionId,
		});
		if (!input) {
			return null;
		}
		let question: string;
		try {
			const startedAt = Date.now();
			const response = await writeAnchorQuestion(
				buildToolQuestionPrompt(input)
			);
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
		await ctx.runMutation(internal.followUps.rewrite.anchorOnTool, {
			cardId: input.cardId,
			itemId: input.itemId,
			question,
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Anchor a follow-up on its tool, if it still may change (rechecked here: a
 * nudge, a return or a showing may have come while the writer wrote) and the
 * tool is still theirs to ask about.
 */
export const anchorOnTool = internalMutation({
	args: {
		cardId: v.id("follow_up_cards"),
		itemId: v.id("memory_items"),
		question: v.string(),
	},
	handler: async (ctx, { cardId, itemId, question }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (!(card && (await rewritable(ctx, card)))) {
			return null;
		}
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		if (!(await anchoredTool(ctx, access, itemId))) {
			return null;
		}
		await ctx.db.patch("follow_up_cards", cardId, {
			anchorItemId: itemId,
			anchorKind: "tool",
			anchorQuestion: question,
		});
		return null;
	},
	returns: v.null(),
});
