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
import { sessionOfCard } from "../followUps/cardSession";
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

export const NOTE_MAX_CHARS = 500;

const ASKED = {
	lighter: "What helped?",
	processed: "What got you there?",
} as const;

export const askedOf = (card: Pick<Doc<"follow_up_cards">, "userResponse">) =>
	card.userResponse === "lighter" || card.userResponse === "processed"
		? ASKED[card.userResponse]
		: null;

export async function noteMayTeach(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">
): Promise<boolean> {
	if (card.tier === "acute") {
		return false;
	}
	// A card opened without a session teaches on its own (`noteInput` holds it
	// to when memory was last turned on).
	const session = await sessionOfCard(ctx, card);
	return (
		session === undefined ||
		Boolean(session && teaches(session) && !isCrisisSession(session))
	);
}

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

export const noteInput = internalQuery({
	args: {
		at: v.number(),
		cardId: v.id("follow_up_cards"),
		now: queryNowArg,
	},
	handler: async (ctx, { at, cardId, now }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (!(card && card.helpedNote?.at === at)) {
			return null;
		}
		const profileId = card.emotionalProfileId;
		const setting = await memorySetting(ctx, profileId);
		const session = await sessionOfCard(ctx, card);
		const asked = askedOf(card);
		if (
			!(
				setting.personalMemory &&
				session !== null &&
				(session?.createdAt ?? card.createdAt) >= setting.since &&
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
				day: calendarDay(at, await timezoneOf(ctx, profileId)),
				peopleOnly: false,
				...(session && { sessionId: session._id }),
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
				// Absent when the card was opened without a session.
				sessionId: v.optional(v.id("sessions")),
				text: v.string(),
			}),
		})
	),
});

export const extractNote = internalAction({
	args: { at: v.number(), cardId: v.id("follow_up_cards") },
	handler: async (ctx, { at, cardId }) => {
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
			sessions: [{ ...input.session, sessionId: input.session.sessionId }],
		});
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
