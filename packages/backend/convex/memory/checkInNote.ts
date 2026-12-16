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
import { clientNow, queryNowArg } from "../lib/queryClock";
import { calendarDay } from "./eventPolicy";
import {
	isCrisisSession,
	memorySetting,
	memoryUnchanged,
	timezoneOf,
} from "./gate";
import {
	beingErased,
	embedKept,
	extractionContext,
	extractionContextFields,
	keepToldWords,
	keptToEmbed,
	laneItemsValidator,
	propose,
	savedItemValidator,
} from "./items";
import { memoryPool } from "./pools";
import { teaches } from "./readMarks";

// =============================================================
// A CHECK-IN'S NOTE (#1109): what they typed under What helped? (after a
// lighter answer) or What got you there? (after I worked through it) is
// read by memory extraction as their own words, by the same rules as a
// session's, so a tool they name is kept as stated, with their quote.
//
// Sent once per check-in (`followUps/whatHelped.tell`), and read on the
// memory pool off their path. Never from an acute check-in, a session whose
// words stay private (crisis, an elevated Talk), with memory off, or for an
// answer that isn't good. What it keeps rests on the session the check-in
// asked about, and goes with it; the new items' ids go on the card, so the
// check-in can say "I'll remember that…" once they are kept, and Undo
// forgets exactly those. Keeping nothing shows nothing and is no error.
// =============================================================

/** A note's words read, at most: a few sentences, never a session. */
export const NOTE_MAX_CHARS = 500;

/** What the check-in asked, after each good answer, as the model is told. */
const ASKED = {
	lighter: "What helped?",
	processed: "What got you there?",
} as const;

/** The question a good answer asked for their words, or null for any other. */
export const askedOf = (card: Pick<Doc<"follow_up_cards">, "userResponse">) =>
	card.userResponse === "lighter" || card.userResponse === "processed"
		? ASKED[card.userResponse]
		: null;

/**
 * Whether memory may read a note on this check-in: not acute, and about a
 * session whose words may teach memory (never a crisis, nor an elevated
 * Talk). Its answer is checked apart (`askedOf`): it may not be saved yet.
 */
export async function noteMayTeach(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">
): Promise<boolean> {
	if (card.tier === "acute") {
		return false;
	}
	const session = await ctx.db.get("sessions", card.sessionId);
	return Boolean(session && teaches(session) && !isCrisisSession(session));
}

/** Read a check-in's note on the memory pool. `at` names the note sent. */
export async function queueNote(
	ctx: MutationCtx,
	cardId: Id<"follow_up_cards">,
	at: number
): Promise<void> {
	await memoryPool.enqueueAction(ctx, internal.memory.checkInNote.extractNote, {
		at,
		cardId,
	});
}

/**
 * What reading the note takes, in one transaction, or null when there is
 * nothing memory may read: the note gone or sent again, memory off, or a
 * check-in or session it may not learn from (checked again here: it may
 * have changed since it was sent).
 */
export const noteInput = internalQuery({
	args: {
		at: v.number(),
		cardId: v.id("follow_up_cards"),
		// The action's clock, for which events are over (lib/queryClock.ts).
		now: queryNowArg,
	},
	handler: async (ctx, { at, cardId, now }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (!(card && card.helpedNote?.at === at)) {
			return null;
		}
		const profileId = card.emotionalProfileId;
		const setting = await memorySetting(ctx, profileId);
		const session = await ctx.db.get("sessions", card.sessionId);
		const asked = askedOf(card);
		if (
			!(
				setting.personalMemory &&
				session &&
				session.createdAt >= setting.since &&
				asked &&
				(await noteMayTeach(ctx, card))
			)
		) {
			return null;
		}
		const response = await ctx.db
			.query("follow_up_responses")
			.withIndex("by_card", (q) => q.eq("cardId", cardId))
			.first();
		const text = response?.reflectionText?.trim().slice(0, NOTE_MAX_CHARS);
		if (!text) {
			return null;
		}
		return {
			...(await extractionContext(ctx, profileId, clientNow(now))),
			generation: setting.generation,
			profileId,
			session: {
				asked,
				// The day the note was said (`at`), so "Thursday" dates from it,
				// however late the pool reads it.
				day: calendarDay(at, await timezoneOf(ctx, profileId)),
				peopleOnly: false,
				sessionId: session._id,
				text,
			},
		};
	},
	returns: v.union(
		v.null(),
		v.object({
			...extractionContextFields,
			generation: v.number(),
			profileId: v.id("emotional_profiles"),
			session: v.object({
				asked: v.string(),
				day: v.string(),
				peopleOnly: v.boolean(),
				sessionId: v.id("sessions"),
				text: v.string(),
			}),
		})
	),
});

/**
 * Read a check-in's note: one model call through the extraction policy,
 * then the store and the item lane. An unreadable reply throws, so the pool
 * tries the same words again.
 */
export const extractNote = internalAction({
	args: { at: v.number(), cardId: v.id("follow_up_cards") },
	handler: async (ctx, { at, cardId }) => {
		// Read before the words: a wipe after this leaves the reply nothing.
		const readAt = Date.now();
		const input = await ctx.runQuery(internal.memory.checkInNote.noteInput, {
			at,
			cardId,
			now: readAt,
		});
		if (!input) {
			return null;
		}
		const reply = await propose(ctx, input.profileId, "memory_items", {
			doNotRecord: input.doNotRecord,
			doNotRecordHint: input.doNotRecordHint,
			known: input.known,
			sessions: [input.session],
		});
		// A few sentences never run past the reply's limit; if they did,
		// nothing is kept.
		const items = (reply?.items ?? []).map(({ day, item }) => ({
			...(day ? { day } : {}),
			item,
		}));
		const saved = await ctx.runMutation(internal.memory.checkInNote.saveNote, {
			at,
			cardId,
			generation: input.generation,
			items,
			readAt,
		});
		await embedKept(
			ctx,
			input.profileId,
			input.generation,
			saved,
			"memory_items"
		);
		return null;
	},
	returns: v.null(),
});

/**
 * Keep what the note's read admitted, if memory and the note are still as
 * they were read, and put the new items' ids on the check-in. Returns the
 * items to embed.
 */
export const saveNote = internalMutation({
	args: {
		at: v.number(),
		cardId: v.id("follow_up_cards"),
		generation: v.number(),
		items: v.array(
			v.object({ day: v.optional(v.string()), item: savedItemValidator })
		),
		readAt: v.number(),
	},
	handler: async (ctx, { at, cardId, generation, items, readAt }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (!(card && card.helpedNote?.at === at)) {
			return [];
		}
		const profileId = card.emotionalProfileId;
		if (
			!(await memoryUnchanged(ctx, profileId, generation)) ||
			(await beingErased(ctx, profileId, readAt))
		) {
			return [];
		}
		// Saved already (a retry of this read): what it kept stands, so the
		// check-in still says "I'll remember that…" and Undo still finds it;
		// only its embeds are tried again.
		if (card.helpedNote.kept !== undefined) {
			return await keptToEmbed(ctx, profileId, [
				...card.helpedNote.kept,
				...(card.helpedNote.revised ?? []),
			]);
		}
		const kept = await keepToldWords(
			ctx,
			profileId,
			card.sessionId,
			items,
			Date.now()
		);
		if (!kept) {
			return [];
		}
		const revised = kept.toEmbed
			.map((entry) => entry.id)
			.filter((id) => !kept.fresh.includes(id));
		await ctx.db.patch("follow_up_cards", card._id, {
			helpedNote: {
				at,
				kept: kept.fresh,
				...(revised.length > 0 ? { revised } : {}),
			},
		});
		return kept.toEmbed;
	},
	returns: laneItemsValidator,
});
