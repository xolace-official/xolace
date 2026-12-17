/**
 * A follow-up's rewrite once memory has read its session (#1104, spec #1102).
 *
 * The question is written when the session completes, before extraction has
 * read it, so a follow-up (a safety one above all) is never dropped. Once
 * extraction has saved what the session told it, the follow-up is rewritten
 * once, and only while it can still change unseen: `pending` (not shown),
 * no nudge queued for it, not rewritten before, and never acute. Code picks
 * the anchor, the first rung of `ANCHOR_RUNGS` that finds one: an upcoming
 * event told in that session whose day starts before the second nudge
 * (`eventToldIn`, #1107; asked in two versions, before and after it), else
 * a tool the user said helped in it (`toolToldIn`), else the person or fact
 * from it weighing most (`toldItemIn`, #1106), each told and in reach. The
 * writer reads only that, the session's mirror and the told-only memory
 * profile (the gate's `followUp` reader). The question goes in
 * `anchorQuestion`; `cardText` stays the feeling question old builds, the
 * nudge and the widget read (ADR 0005). No anchor, memory off, a writer
 * failure or a late extraction: the first text stands.
 *
 * "No nudge queued" means no `outreach` row at all, a deferred one included,
 * and "not rewritten before" means no `anchorKind`; `anchorOnItem` checks it
 * all again after the model call. An item said again in a later session
 * keeps the `sessionId` it rests on and gets `lastSightedIn`, so that
 * session's follow-up may ask about it too. The memory profile is the gate's
 * `TOLD_ONLY` one, which the first card writer reads as well. The call
 * records as `follow_up_anchor` in the cost ledger.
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
	buildEventQuestionPrompt,
	buildToldItemQuestionPrompt,
	buildToolQuestionPrompt,
} from "../ai/prompts/followUpCardWriter";
import {
	extractTextFromResponse,
	FOLLOW_UP_CARD_MODEL,
} from "../ai/providers/anthropic";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { recordAnthropicCall } from "../memory/costLedger";
import { dayInWords } from "../memory/eventPolicy";
import {
	type AnchoringCard,
	anchoredEvent,
	anchoredEventDay,
	anchoredToldItem,
	anchoredTool,
	eventToldIn,
	type MemoryAccess,
	memoryAccess,
	openMemory,
	toldItemIn,
	toolToldIn,
} from "../memory/gate";
import {
	type Anchor,
	type AnchorVersion,
	anchorOf,
	cardTextOf,
	type MemoryAnchorKind,
	memoryAnchorKindValidator,
	withoutMove,
} from "./anchors";
import { anchorVersion } from "./eventVersion";
import { planEventNudge } from "./nudgePlan";

/** A question longer than this is a bad reply: the first text stands. */
const MAX_QUESTION_CHARS = 200;

/** Room for an event's two questions (#1107); one question's is the writer's default. */
const EVENT_QUESTIONS_MAX_TOKENS = 200;

/** One live card per session (`createAndStart`); this only bounds strays. */
const CARDS_PER_SESSION = 5;

/** The writer's reply as the card's question, or both an event's (#1107). */
interface Questions {
	after?: string;
	question: string;
}

/** One rung of the anchor picker: a kind of anchor, and how to find one. */
interface AnchorRung {
	/**
	 * The day an event's follow-up asks about (#1107), or null while it may
	 * not anchor on it. Absent: no day.
	 */
	day?: (
		ctx: QueryCtx,
		item: Doc<"memory_items">,
		card: AnchoringCard
	) => Promise<string | null>;
	/** The picked item while it may still be asked about at `now`, or null. */
	held: (
		ctx: QueryCtx,
		access: MemoryAccess,
		itemId: Id<"memory_items">,
		now: number
	) => Promise<Doc<"memory_items"> | null>;
	kind: MemoryAnchorKind;
	/** Room for the writer's reply. */
	maxTokens?: number;
	/** What a session's follow-up may anchor on, or null: the next rung. */
	pick: (
		ctx: QueryCtx,
		access: MemoryAccess,
		session: Doc<"sessions">,
		now: number,
		card: AnchoringCard
	) => Promise<Doc<"memory_items"> | null>;
	/** The writer's prompt for its question. */
	prompt: (ctx: AnchorQuestionContext) => { system: string; user: string };
	/** The writer's reply read as its questions, or null: unusable. */
	read: (reply: string) => Questions | null;
}

/** A question as the writer gave it, or null when it is unusable. */
function usable(text: string | undefined): string | null {
	const question = text?.trim().replace(/^["']|["']$/g, "");
	return question && question.length <= MAX_QUESTION_CHARS ? question : null;
}

/** One question, the reply whole. */
const oneQuestion = (reply: string): Questions | null => {
	const question = usable(reply);
	return question ? { question } : null;
};

/**
 * An event's two questions (#1107), "Before: …" and "After: …", or null.
 * Each is read on its own line: spaces and tabs only around the label, so
 * an empty "Before:" never takes the line after it.
 */
function beforeAndAfter(reply: string): Questions | null {
	const line = (label: string) =>
		usable(new RegExp(`^[ \\t]*${label}:[ \\t]*(.*)$`, "im").exec(reply)?.[1]);
	const question = line("Before");
	const after = line("After");
	return question && after ? { after, question } : null;
}

/**
 * The anchor picker (spec #1102), in order: the first rung that finds an
 * item wins, else the mirror. Each kind's answers and credit sit in
 * `followUps/anchors.ts`.
 */
const ANCHOR_RUNGS: readonly AnchorRung[] = [
	{
		day: anchoredEventDay,
		held: anchoredEvent,
		kind: "event",
		maxTokens: EVENT_QUESTIONS_MAX_TOKENS,
		pick: eventToldIn,
		prompt: buildEventQuestionPrompt,
		read: beforeAndAfter,
	},
	{
		held: anchoredTool,
		kind: "tool",
		pick: toolToldIn,
		prompt: buildToolQuestionPrompt,
		read: oneQuestion,
	},
	{
		held: anchoredToldItem,
		kind: "told_item",
		pick: toldItemIn,
		prompt: buildToldItemQuestionPrompt,
		read: oneQuestion,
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
	/** An anchored event's day (#1107), "YYYY-MM-DD". */
	date: v.optional(v.string()),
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
	args: { now: queryNowArg, sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId, ...args }) => {
		const card = await rewritableCard(ctx, sessionId);
		const session = await ctx.db.get("sessions", sessionId);
		if (!(card && session)) {
			return null;
		}
		const now = clientNow(args.now);
		const memory = await openMemory(
			ctx,
			card.emotionalProfileId,
			"followUp",
			now
		);
		let picked: {
			date: string | null;
			item: Doc<"memory_items">;
			kind: MemoryAnchorKind;
		} | null = null;
		for (const rung of ANCHOR_RUNGS) {
			const item = await rung.pick(ctx, memory.access, session, now, card);
			if (item) {
				const date = rung.day ? await rung.day(ctx, item, card) : null;
				picked = { date, item, kind: rung.kind };
				break;
			}
		}
		if (!picked) {
			return null;
		}
		return {
			cardId: card._id,
			...(picked.date ? { date: picked.date } : {}),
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
			now: Date.now(),
			sessionId,
		});
		const rung = input && rungOf(input.kind);
		if (!(input && rung)) {
			return null;
		}
		let questions: Questions | null;
		try {
			const startedAt = Date.now();
			const response = await writeAnchorQuestion(
				rung.prompt({
					...input,
					day: input.date ? dayInWords(input.date) : null,
				}),
				rung.maxTokens
			);
			await recordAnthropicCall(ctx, {
				feature: "follow_up_anchor",
				model: FOLLOW_UP_CARD_MODEL,
				profileId: input.profileId,
				response,
				startedAt,
			});
			questions = rung.read(extractTextFromResponse(response));
		} catch (err) {
			console.error("[followUpRewrite] writer failed; first text stands", {
				message: err instanceof Error ? err.message : String(err),
				sessionId,
			});
			return null;
		}
		if (!questions) {
			return null;
		}
		await ctx.runMutation(internal.followUps.rewrite.anchorOnItem, {
			cardId: input.cardId,
			itemId: input.itemId,
			kind: input.kind,
			question: questions.question,
			...(questions.after ? { questionAfter: questions.after } : {}),
		});
		return null;
	},
	returns: v.null(),
});

/**
 * Anchor a follow-up on its item, if it still may change (rechecked here: a
 * nudge, a return or a showing may have come while the writer wrote) and the
 * item is still theirs to ask about. An event's also plans its nudge.
 */
export const anchorOnItem = internalMutation({
	args: {
		cardId: v.id("follow_up_cards"),
		itemId: v.id("memory_items"),
		kind: memoryAnchorKindValidator,
		question: v.string(),
		/** An event's question once its day is over (#1107). */
		questionAfter: v.optional(v.string()),
	},
	handler: async (ctx, { cardId, itemId, kind, question, questionAfter }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		const rung = rungOf(kind);
		if (!(card && rung && (await rewritable(ctx, card)))) {
			return null;
		}
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		// The very version the writer read: a correction while it wrote makes
		// its question about words the user has since changed.
		const item = await rung.held(ctx, access, itemId, Date.now());
		if (!item || item._id !== itemId) {
			return null;
		}
		// An event's day, from that version: still in the window, and both its
		// questions written.
		let date: string | null = null;
		if (rung.day) {
			date = await rung.day(ctx, item, card);
			if (!(date && questionAfter)) {
				return null;
			}
		}
		await ctx.db.patch("follow_up_cards", cardId, {
			anchorItemId: itemId,
			anchorKind: kind,
			anchorQuestion: question,
			...(date ? { anchorDate: date, anchorQuestionAfter: questionAfter } : {}),
		});
		// Its one nudge, the morning after the event, replaces the cadence
		// (#1110). No nudge has gone yet: `rewritable` checked.
		if (date) {
			await planEventNudge(ctx, card, date);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * What a follow-up asks and offers, as its user may see it at `now` (the
 * caller's: a query takes it from its client or action): its stored
 * anchor while the item it rests on is still theirs to ask about (in reach,
 * not forgotten, not corrected since, memory on), else its mirror, as `cardText` asks it. Every
 * reader that shows or resolves an anchor goes through this, so a forgotten
 * person or tool is never named again.
 */
export async function heldAnchor(
	ctx: QueryCtx,
	card: Pick<
		Doc<"follow_up_cards">,
		| "anchorDate"
		| "anchorItemId"
		| "anchorKind"
		| "anchorQuestion"
		| "anchorQuestionAfter"
		| "cardText"
		| "emotionalProfileId"
		| "tier"
	>,
	now: number,
	version: AnchorVersion = "before"
): Promise<Anchor> {
	return (await heldAnchorWithItem(ctx, card, now, version)).anchor;
}

/**
 * `heldAnchor`, with the item it holds, read through the gate: null when the
 * card asks its mirror. For a reader that must look at what the anchor is
 * about before it shows the question (Telegram's reveal, #1112).
 */
export async function heldAnchorWithItem(
	ctx: QueryCtx,
	card: Parameters<typeof heldAnchor>[1],
	now: number,
	version: AnchorVersion = "before"
): Promise<{ anchor: Anchor; item: Doc<"memory_items"> | null }> {
	const kind = card.anchorKind;
	if (kind && kind !== "mirror" && card.anchorItemId) {
		const rung = rungOf(kind);
		const access = await memoryAccess(ctx, card.emotionalProfileId, "followUp");
		// The very version its question was written from, as `anchorOnItem`
		// checks: a correction since makes the question about words they changed.
		const held = rung && (await rung.held(ctx, access, card.anchorItemId, now));
		if (held?._id === card.anchorItemId) {
			const anchor = anchorOf(card, version);
			// A yearly event keeps its day: It got moved is for a one-off (#1111).
			return {
				anchor: held.event?.recurs === "yearly" ? withoutMove(anchor) : anchor,
				item: held,
			};
		}
	}
	return { anchor: anchorOf({ ...card, anchorKind: undefined }), item: null };
}

/**
 * A follow-up's feeling question as it reads at `now`: an event's after
 * version once its day is over (#1107), only while `heldAnchor` still holds
 * the event; else `cardText` as written, so a forgotten event's card never
 * says it is behind them. For the readers that show text alone (the widget,
 * Telegram's reveal and reply).
 */
export async function heldCardText(
	ctx: QueryCtx,
	card: Parameters<typeof heldAnchor>[1],
	now: number
): Promise<string> {
	const version = await anchorVersion(ctx, card, now);
	const anchor = await heldAnchor(ctx, card, now, version);
	return anchor.kind === "mirror" ? card.cardText : cardTextOf(card, version);
}
