import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type QueryCtx, query } from "../_generated/server";
import { endExperiment } from "../kits/experimentCard";
import { requireAuth } from "../lib/auth";
import {
	isCardWaiting,
	WAITING_CARD_LIFETIME_MS,
	waitingSince,
} from "../lib/followUpCadence";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { collapseCard } from "../outreach/telegram/checkIn";
import schema from "../schema";
import {
	anchorAnswerValidator,
	anchorOf,
	anchorValidator,
	answeredByFeeling,
	answerResponseValidator,
	cardTextOf,
	saysHowItWent,
} from "./anchors";
import { returnsOnOpen } from "./eventCheckIn";
import { anchorVersion } from "./eventVersion";
import { heldAnchor } from "./rewrite";

const CANDIDATES_PER_STATUS = 5;

const cardFields = schema.tables.follow_up_cards.validator.fields;

export const waitingCardValidator = v.object({
	_id: v.id("follow_up_cards"),
	// What the check-in asks and its answers. Always sent; optional so
	// a client can fall back to `cardText` and its own answers without it.
	anchor: v.optional(anchorValidator),
	// The feeling question builds from before #1103 draw: an anchored
	// event's after version once its day is over.
	cardText: cardFields.cardText,
	// An event check-in's card (#1249): the screen says "Checking in" and
	// offers It got moved or, on a moment, Don't check in about this.
	checkInKind: cardFields.checkInKind,
	// When the session ended unresolved; the client names the day in local time.
	createdAt: cardFields.createdAt,
	// Gates the check-in's "resources are still here" link and sharing.
	escalationDerived: cardFields.escalationDerived,
	origin: cardFields.origin,
	// False while `ready`: the person is back but hasn't seen it yet.
	shown: v.boolean(),
	tier: cardFields.tier,
});

/**
 * The newest `ready` or `shown` card under 3 days into its wait, or null.
 * With `cardId`, that card first while it waits, or while still pending once
 * an event check-in was sent about it (#1249, `returnsOnOpen`): the push
 * naming it is being opened.
 * Unlike `getReadyCard` it ignores the 2-hour re-show cooldown: the greeting
 * and Today's pill show a waiting card whenever it's there.
 */
export const getWaitingCard = query({
	args: {
		// The card a link or push names (#1249): it's the one returned while
		// it still waits, else the newest waiting card. A string: from a link.
		cardId: v.optional(v.string()),
		// The client's local day ("YYYY-MM-DD"), from builds before `now`.
		// Unused: it only changed the subscription's args at midnight.
		day: v.optional(v.string()),
		// When the card's wait and an event's version are read: an event's
		// version turns over at their midnight, so the client's `now` must too.
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const now = clientNow(args.now);
		const named = await namedWaitingCard(ctx, profile._id, args.cardId, now);
		const card = named ?? (await findWaitingCard(ctx, profile._id, now));
		return card ? await toWaitingCard(ctx, card, now) : null;
	},
	returns: v.union(waitingCardValidator, v.null()),
});

/**
 * One of the caller's follow-ups' anchor, by id, or null when it isn't theirs.
 * For a check-in opened with its card in hand (You's Follow-ups), which has
 * every field but this; any status, since a superseded card stays answerable.
 * An event's in the version asked now.
 */
export const getAnchor = query({
	args: {
		cardId: v.id("follow_up_cards"),
		// The client's local day ("YYYY-MM-DD"), from builds before `now`.
		// Unused: it only changed the subscription's args at midnight.
		day: v.optional(v.string()),
		// When the card's wait and an event's version are read: an event's
		// version turns over at their midnight, so the client's `now` must too.
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const card = await ctx.db.get("follow_up_cards", args.cardId);
		if (!card || card.emotionalProfileId !== profile._id) {
			return null;
		}
		const now = clientNow(args.now);
		return await heldAnchor(
			ctx,
			card,
			now,
			await anchorVersion(ctx, card, now)
		);
	},
	returns: v.union(anchorValidator, v.null()),
});

/** An answered check-in, as the app opens it on its next step. */
const answeredCardValidator = v.object({
	/** The answer they gave, as the check-in drew it. */
	answer: v.object({
		answer: anchorAnswerValidator,
		label: v.string(),
		response: answerResponseValidator,
	}),
	card: waitingCardValidator,
});

/**
 * One of the caller's answered follow-ups, by id, as it was answered, or
 * null: not theirs, not answered, or answered with no answer (a vent, a
 * dismiss). For a check-in opened on its next step (`answered=1`, Telegram's
 * link after a not-good answer): the app shows that step for the
 * answer given, never the question again. The anchor is read in the version
 * that was answered (an event's after one when the answer says how it went)
 * through `heldAnchor`; once it is forgotten, or memory is off, the mirror
 * asks, with the mirror answer the response reads as.
 */
export const getAnswered = query({
	args: {
		// A string: the id comes from a link, so a malformed one is no card.
		cardId: v.string(),
		// When its anchor is read: a forgotten or expired item leaves it.
		now: queryNowArg,
	},
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const cardId = ctx.db.normalizeId("follow_up_cards", args.cardId);
		const card = cardId ? await ctx.db.get("follow_up_cards", cardId) : null;
		if (
			card?.emotionalProfileId !== profile._id ||
			card.status !== "resolved"
		) {
			return null;
		}
		const version = saysHowItWent(card.anchorKind, card.anchorAnswer)
			? "after"
			: "before";
		const held = await heldAnchor(ctx, card, clientNow(args.now), version);
		const given = card.anchorAnswer ?? card.userResponse;
		const anchor =
			held.answers.some((a) => a.answer === given) && !answeredByFeeling(card)
				? held
				: anchorOf({ ...card, anchorKind: undefined });
		const answer = anchor.answers.find(
			(a) => a.answer === (anchor === held ? given : card.userResponse)
		);
		if (!answer?.response) {
			return null;
		}
		return {
			answer: {
				answer: answer.answer,
				label: answer.label,
				response: answer.response,
			},
			card: {
				_id: card._id,
				anchor,
				cardText:
					anchor.kind === "mirror" ? card.cardText : cardTextOf(card, version),
				createdAt: card.createdAt,
				escalationDerived: card.escalationDerived,
				...checkInOf(card),
				shown: true,
				tier: card.tier,
			},
		};
	},
	returns: v.union(answeredCardValidator, v.null()),
});

async function namedWaitingCard(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	cardId: string | undefined,
	now: number
): Promise<Doc<"follow_up_cards"> | null> {
	const id = cardId ? ctx.db.normalizeId("follow_up_cards", cardId) : null;
	const card = id ? await ctx.db.get("follow_up_cards", id) : null;
	// Pending too, once a check-in was sent about it: its push is being opened.
	return card?.emotionalProfileId === emotionalProfileId &&
		(returnsOnOpen(card) || isCardWaiting(card, now))
		? card
		: null;
}

export async function findWaitingCard(
	ctx: QueryCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	now: number
): Promise<Doc<"follow_up_cards"> | null> {
	const byStatus = (status: "ready" | "shown") =>
		ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", emotionalProfileId).eq("status", status)
			)
			.order("desc")
			.take(CANDIDATES_PER_STATUS);
	const [ready, shown] = await Promise.all([
		byStatus("ready"),
		byStatus("shown"),
	]);
	return (
		[...ready, ...shown]
			.filter((c) => isCardWaiting(c, now))
			.sort((a, b) => b.createdAt - a.createdAt)[0] ?? null
	);
}

const checkInOf = (card: Doc<"follow_up_cards">) => ({
	...(card.origin && { origin: card.origin }),
	...(card.checkInKind && { checkInKind: card.checkInKind }),
});

async function toWaitingCard(
	ctx: QueryCtx,
	card: Doc<"follow_up_cards">,
	now: number
): Promise<Infer<typeof waitingCardValidator>> {
	const version = await anchorVersion(ctx, card, now);
	const anchor = await heldAnchor(ctx, card, now, version);
	return {
		_id: card._id,
		anchor,
		cardText:
			anchor.kind === "mirror" ? card.cardText : cardTextOf(card, version),
		createdAt: card.createdAt,
		escalationDerived: card.escalationDerived,
		...checkInOf(card),
		shown: card.status === "shown",
		tier: card.tier,
	};
}

export const expireShownCard = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, args) => {
		const card = await ctx.db.get("follow_up_cards", args.cardId);
		if (card?.status !== "shown") {
			return null;
		}
		if (Date.now() - waitingSince(card) < WAITING_CARD_LIFETIME_MS) {
			return null;
		}
		await ctx.db.patch("follow_up_cards", card._id, { status: "expired" });
		await collapseCard(ctx, card._id);
		await endExperiment(ctx, card, { how: "lapsed" });
		return null;
	},
	returns: v.null(),
});
