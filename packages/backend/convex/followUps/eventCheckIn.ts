import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	mutation,
	type QueryCtx,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { hasPremium } from "../lib/premium";
import { deleteCheckIns, sayableName } from "../memory/checkIns";
import { checkInDueAt, plusDays } from "../memory/eventPolicy";
import {
	anchoredChain,
	anchoredMoment,
	anchoredTool,
	type MemoryAccess,
	memoryAccess,
	reachableItem,
	timezoneOf,
} from "../memory/gate";
import { momentQuestion } from "../memory/momentPolicy";
import { queueProfileBuild } from "../memory/profileStore";
import { collapseCard } from "../outreach/telegram/checkIn";
import type { CheckInKind } from "./anchors";
import { EVENT_AFTER_CARD_TEXT } from "./anchors";
import { type ResolveSource, resolveCardCore } from "./resolve";

/**
 * An event check-in's card (#1249). Each delivered event check-in (the
 * morning of an upcoming event, the morning after it, or an anticipated
 * moment's day) opens a `ready` card with no session, no workflow and no
 * nudge, so the push or Telegram message opens the full check-in screen and
 * its answer takes the usual path (`resolveCardCore`). It's made as the
 * delivery is claimed, so a held push leaves none.
 */

const OPEN_STATUSES = ["pending", "ready", "shown"] as const;
const OPEN_CARDS_READ = 20;

/** What the check-in's card says when memory no longer holds what it asks about. */
const DAY_CARD_TEXT = "How are you feeling today?";

export function dayOfQuestion(name: string | undefined): string {
	return name
		? `Today's ${name}. How are you feeling about it?`
		: "Today's the day you mentioned. How are you feeling about it?";
}

export function dayAfterQuestion(name: string | undefined): string {
	return name ? `How did ${name} go?` : "How did it go?";
}

export type CheckIn = NonNullable<
	Extract<Doc<"outreach">["moment"], { kind: "memory_item" }>["checkIn"]
>;

const chainOf = (
	ctx: QueryCtx,
	access: MemoryAccess,
	itemId: Id<"memory_items"> | undefined,
	now: number
) => (itemId ? anchoredChain(ctx, access, itemId, now) : null);

/** Open cards anchored on this item's chain and day, newest first. */
async function openCardsOn(
	ctx: QueryCtx,
	access: MemoryAccess,
	item: Doc<"memory_items">,
	date: string,
	now: number
): Promise<Doc<"follow_up_cards">[]> {
	const chain = item.chainId ?? item._id;
	const found: Doc<"follow_up_cards">[] = [];
	for (const status of OPEN_STATUSES) {
		const cards = await ctx.db
			.query("follow_up_cards")
			.withIndex("by_profile_status", (q) =>
				q.eq("emotionalProfileId", item.emotionalProfileId).eq("status", status)
			)
			.order("desc")
			.take(OPEN_CARDS_READ);
		for (const card of cards) {
			if (
				card.anchorKind === "event" &&
				card.anchorDate === date &&
				(await chainOf(ctx, access, card.anchorItemId, now)) === chain
			) {
				found.push(card);
			}
		}
	}
	return found.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * When the check-in's window ends: the end of its push's day (the day after's,
 * for a day-after card), and never before the push itself may still go (a
 * moment's evening can run past midnight).
 */
function windowEndsAt(
	checkIn: CheckIn,
	until: number | undefined,
	timezone: string | undefined
): number {
	const days = checkIn.kind === "day_after" ? 2 : 1;
	const dayEnds = checkInDueAt(plusDays(checkIn.date, days), timezone, 0) - 1;
	return Math.max(dayEnds, until ?? dayEnds);
}

function questionsOf(
	item: Doc<"memory_items">,
	kind: CheckInKind,
	plus: boolean
): Pick<
	Doc<"follow_up_cards">,
	"anchorQuestion" | "anchorQuestionAfter" | "cardText"
> {
	if (kind === "moment") {
		return {
			cardText: DAY_CARD_TEXT,
			...(item.moment && { anchorQuestion: momentQuestion(item.moment) }),
		};
	}
	const name = item.event
		? sayableName({ event: item.event, plus, text: item.text })
		: undefined;
	return {
		anchorQuestion: dayOfQuestion(name),
		anchorQuestionAfter: dayAfterQuestion(name),
		cardText: kind === "day_after" ? EVENT_AFTER_CARD_TEXT : DAY_CARD_TEXT,
	};
}

/**
 * Whether the card is still on the day its outreach's check-in asks about.
 * "It got moved" re-dates a session's card in place, so a send that settles
 * after the move is about a day the card no longer holds. An outreach with
 * no check-in day (a nudge) always is.
 */
export function onCheckInDay(
	card: Doc<"follow_up_cards">,
	outreach: Doc<"outreach">
): boolean {
	const { moment } = outreach;
	return (
		moment?.kind !== "memory_item" ||
		moment.checkIn === undefined ||
		card.anchorDate === moment.checkIn.date
	);
}

/**
 * Marks the card an event check-in names once it was sent (`checkInSentAt`),
 * on every channel's success and never at claim: a failed send leaves the
 * card as it was. Sent means the provider accepted it (Expo, Telegram), not
 * that it reached the phone: that is the rule. Only the first send marks it;
 * "It got moved" clears it, and a send that settles after the move, about the
 * old day, leaves it cleared.
 */
export async function markCheckInSent(
	ctx: MutationCtx,
	outreachId: Id<"outreach">
): Promise<void> {
	const outreach = await ctx.db.get("outreach", outreachId);
	const card =
		outreach?.intent === "event_check_in" && outreach.followUpId
			? await ctx.db.get("follow_up_cards", outreach.followUpId)
			: null;
	if (
		outreach &&
		card &&
		card.checkInSentAt === undefined &&
		onCheckInDay(card, outreach)
	) {
		await ctx.db.patch("follow_up_cards", card._id, {
			checkInSentAt: Date.now(),
		});
	}
}

/**
 * A pending card the person may take as a return with no same-sitting gap:
 * an event check-in naming it was sent, so opening the app answers it.
 */
export const returnsOnOpen = (card: Doc<"follow_up_cards">): boolean =>
	card.status === "pending" && card.checkInSentAt !== undefined;

/** A new event check-in's card, before it's made. */
type NewCheckInCard = Omit<
	Doc<"follow_up_cards">,
	"_creationTime" | "_id" | "createdAt" | "readyAt"
>;

/**
 * The card this check-in opens (#1249): one already open on the same event and
 * day, or the fields of the one it makes and the cards that gives way to.
 * Writes nothing, so the push's hint can read it ahead (#1252).
 */
export async function checkInCard(
	ctx: QueryCtx,
	access: MemoryAccess,
	item: Doc<"memory_items">,
	checkIn: CheckIn,
	now: number
): Promise<
	| { open: Doc<"follow_up_cards"> }
	| { fields: NewCheckInCard; open: null; replaces: Doc<"follow_up_cards">[] }
> {
	const cards = await openCardsOn(ctx, access, item, checkIn.date, now);
	const open =
		cards.find((c) => c.origin === undefined) ??
		cards.find((c) => c.checkInKind === checkIn.kind);
	if (open) {
		return { open };
	}
	const { emotionalProfileId } = item;
	const profile = await ctx.db.get("emotional_profiles", emotionalProfileId);
	const plus = profile !== null && (await hasPremium(ctx, profile));
	return {
		fields: {
			anchorDate: checkIn.date,
			anchorItemId: item._id,
			anchorKind: "event",
			...questionsOf(item, checkIn.kind, plus),
			checkInKind: checkIn.kind,
			emotionalProfileId,
			escalationDerived: false,
			origin: "event_check_in",
			status: "ready",
			tier: "standard",
		},
		open: null,
		replaces: cards.filter(
			(c) => c.checkInKind === "day_of" && checkIn.kind === "day_after"
		),
	};
}

/**
 * What the push's hint fitted to this same card (#1252), so opening it needn't
 * search again: those still theirs, since a kit may have gone while it waited.
 */
async function hintedFit(
	ctx: QueryCtx,
	{ emotionalProfileId, kitHint }: Doc<"outreach">,
	now: number
): Promise<Pick<Doc<"follow_up_cards">, "fittingTools">> {
	if (!kitHint) {
		return {};
	}
	const access = await memoryAccess(ctx, emotionalProfileId, "followUp");
	const held: Id<"memory_items">[] = [];
	for (const id of kitHint) {
		if (await anchoredTool(ctx, access, id, now)) {
			held.push(id);
		}
	}
	return held.length > 0 ? { fittingTools: held } : {};
}

/**
 * The card an event check-in opens as it's delivered, made or reused: an
 * open card already on the same event and day (a session's) is the one it
 * opens. Null when it opens none: an outreach queued before cards, or an
 * item memory no longer holds.
 */
export async function openEventCheckInCard(
	ctx: MutationCtx,
	outreach: Doc<"outreach">
): Promise<Id<"follow_up_cards"> | null> {
	const { moment } = outreach;
	if (
		outreach.intent !== "event_check_in" ||
		moment?.kind !== "memory_item" ||
		!moment.checkIn
	) {
		return null;
	}
	const { checkIn } = moment;
	const now = Date.now();
	const access = await memoryAccess(
		ctx,
		outreach.emotionalProfileId,
		"eventCheckIn"
	);
	const item = await reachableItem(ctx, access, moment.itemId, now);
	if (!item) {
		return null;
	}
	const card = await checkInCard(ctx, access, item, checkIn, now);
	if (card.open) {
		// A session's is left as it is, pending or not. Once the check-in is sent
		// it carries the mark, and the return then comes from `markReturn` (named
		// or not) or `markShown`, with no same-sitting gap. An ignored push leaves
		// it to its own workflow's nudges and expiry.
		return card.open._id;
	}
	// The morning after makes its own card: an unanswered one from the
	// morning of gives way to it.
	for (const { _id } of card.replaces) {
		await ctx.db.patch("follow_up_cards", _id, { status: "superseded" });
		await collapseCard(ctx, _id);
	}
	const cardId = await ctx.db.insert("follow_up_cards", {
		...card.fields,
		...(await hintedFit(ctx, outreach, now)),
		createdAt: now,
		readyAt: now,
	});
	await ctx.scheduler.runAt(
		windowEndsAt(
			checkIn,
			moment.until,
			await timezoneOf(ctx, outreach.emotionalProfileId)
		),
		internal.followUps.eventCheckIn.expire,
		{ cardId }
	);
	return cardId;
}

/** The check-in's window is over: an unanswered card closes with it. */
export const expire = internalMutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (!(card && (OPEN_STATUSES as readonly string[]).includes(card.status))) {
			return null;
		}
		await ctx.db.patch("follow_up_cards", cardId, { status: "expired" });
		await collapseCard(ctx, cardId);
		return null;
	},
	returns: v.null(),
});

export const declineOutcomeValidator = v.union(
	v.literal("declined"),
	v.literal("gone")
);
export type DeclineOutcome = Infer<typeof declineOutcomeValidator>;

/**
 * "Don't check in about this", on a moment check-in: Xolace's guess is
 * declined, as Remember's decline does, and the card closes. Gone when the
 * card isn't theirs or isn't a moment check-in's, or memory no longer holds
 * the guess to decline (an open card still closes).
 */
export async function declineCore(
	ctx: MutationCtx,
	args: {
		cardId: Id<"follow_up_cards">;
		profileId: Id<"emotional_profiles">;
		source: ResolveSource;
	}
): Promise<DeclineOutcome> {
	const card = await ctx.db.get("follow_up_cards", args.cardId);
	if (
		card?.emotionalProfileId !== args.profileId ||
		card.checkInKind !== "moment" ||
		!card.anchorItemId
	) {
		return "gone";
	}
	const access = await memoryAccess(ctx, args.profileId, "followUp");
	// Its newest version: the guess may have been seen again since the card.
	const item = await anchoredMoment(ctx, access, card.anchorItemId, Date.now());
	// The card closes first, while its anchor still reads as the moment.
	if ((OPEN_STATUSES as readonly string[]).includes(card.status)) {
		await resolveCardCore(ctx, {
			cardId: card._id,
			declined: item !== null,
			profileId: args.profileId,
			response: "dismissed",
			source: args.source,
		});
	}
	if (item) {
		await ctx.db.patch("memory_items", item._id, { status: "declined" });
		await deleteCheckIns(ctx, [item._id]);
		await queueProfileBuild(ctx, args.profileId);
	}
	// Gone: memory no longer holds the guess (forgotten, declined, or memory
	// off), so there was nothing to decline; the card closed all the same.
	return item ? "declined" : "gone";
}

export const decline = mutation({
	args: { cardId: v.id("follow_up_cards") },
	handler: async (ctx, { cardId }) => {
		const { profile } = await requireAuth(ctx);
		return await declineCore(ctx, {
			cardId,
			profileId: profile._id,
			source: "app",
		});
	},
	returns: declineOutcomeValidator,
});
