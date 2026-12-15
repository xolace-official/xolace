/**
 * "It got moved" (#1111, spec #1102): an event-anchored follow-up's choice
 * that moves the event to the day they pick. Not an answer: the follow-up
 * stays open, asking about the event on its new day.
 *
 * The move is a correction of the event, a new version on the day picked
 * (`memory/items.moveEventOnScreen`), which plans that day's event check-ins
 * in place of the old day's. The card follows it: it anchors on the new
 * version (`heldAnchor` holds only the exact version its question was
 * written from), its `anchorDate` is the new day, so its version switch and
 * its one nudge (`followUps/nudgePlan.ts`) follow, and its questions become
 * ones that name no day (`movedEventQuestions`), since the writer's may name
 * the old one (rewriting a shown card would break the writer's
 * never-after-shown rule).
 *
 * The new version has source `user`, the old words with "(moved to <day>)"
 * (`movedEventText`) and no quote, and is refused by the do-not-record and
 * identifier rules as extraction would be. The old version's event
 * check-ins are deleted. A move past the card's expiry keeps a nudge plan
 * that sends none; the day-after event check-in asks instead.
 */
import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx, mutation } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { calendarDay, daysFrom, isEventDate } from "../memory/eventPolicy";
import { anchoredEvent, memoryAccess, timezoneOf } from "../memory/gate";
import { moveEventOnScreen } from "../memory/items";
import { captureOutreach, planOf } from "../outreach/analytics";
import {
	type AnchorVersion,
	anchorValidator,
	movedEventQuestions,
} from "./anchors";
import { anchorVersion } from "./eventVersion";
import { planEventNudge, plannedNudgeGoes } from "./nudgePlan";
import { heldAnchor } from "./rewrite";

/** How far ahead an event may move: a year, as a day picker offers. */
const MOVE_AHEAD_DAYS = 365;

/** A follow-up still waiting for its answer: one a move keeps open. */
const OPEN_STATUSES = new Set<Doc<"follow_up_cards">["status"]>([
	"pending",
	"ready",
	"shown",
]);

/**
 * What a move did. `moved`: the event and the card are on the new day, and
 * `anchor` is what the check-in asks now. `unchanged`: it was already on
 * that day. `gone`: the card is closed, not theirs, or no longer asks about
 * an event it may move (forgotten, memory off, a yearly one). `refused`:
 * memory may not keep its words (their Never learn list).
 */
const moveOutcomeValidator = v.union(
	v.object({ anchor: anchorValidator, outcome: v.literal("moved") }),
	v.object({
		outcome: v.union(
			v.literal("unchanged"),
			v.literal("gone"),
			v.literal("refused")
		),
	})
);

/**
 * Move the event a follow-up asks about to `date` ("YYYY-MM-DD", their
 * calendar): from yesterday where they are (a phone's day may run ahead of
 * their time zone's) up to a year ahead. Any other day is a client's error.
 */
export const moveEvent = mutation({
	args: { cardId: v.id("follow_up_cards"), date: v.string() },
	handler: async (ctx, { cardId, date }) => {
		const { profile } = await requireAuth(ctx);
		const card = await ctx.db.get("follow_up_cards", cardId);
		if (
			!(
				card &&
				card.emotionalProfileId === profile._id &&
				OPEN_STATUSES.has(card.status) &&
				card.anchorKind === "event" &&
				card.anchorItemId
			)
		) {
			return { outcome: "gone" as const };
		}
		const today = calendarDay(Date.now(), await timezoneOf(ctx, profile._id));
		if (
			!isEventDate(date) ||
			daysFrom(today, date) < -1 ||
			daysFrom(today, date) > MOVE_AHEAD_DAYS
		) {
			throw new ConvexError({
				code: "event_move_day_out_of_range",
				message: "Pick a day from today to a year ahead.",
			});
		}
		// The very version its question was written from, as `heldAnchor`
		// holds it: a correction since, or a forget, and there's nothing to move.
		const access = await memoryAccess(ctx, profile._id, "followUp");
		const held = await anchoredEvent(ctx, access, card.anchorItemId);
		if (
			!held ||
			held._id !== card.anchorItemId ||
			held.event?.recurs === "yearly"
		) {
			return { outcome: "gone" as const };
		}
		if (card.anchorDate === date) {
			return { outcome: "unchanged" as const };
		}
		const shown = await anchorVersion(ctx, card, Date.now());
		const moved = await moveEventOnScreen(
			ctx,
			profile._id,
			access.generation,
			held,
			date
		);
		if (!moved) {
			return { outcome: "refused" as const };
		}
		const questions = movedEventQuestions(held.event?.name);
		const patch = {
			anchorDate: date,
			anchorItemId: moved,
			anchorQuestion: questions.before,
			anchorQuestionAfter: questions.after,
		};
		await ctx.db.patch("follow_up_cards", card._id, patch);
		const now = { ...card, ...patch };
		// Its one nudge, the morning after the new day; only a pending card
		// nudges at all. Past its expiry the plan is kept and sends none.
		if (card.status === "pending") {
			await planEventNudge(ctx, card, date);
		}
		await captureMoved(ctx, now, {
			daysMoved: card.anchorDate ? daysFrom(card.anchorDate, date) : 0,
			shown,
		});
		return {
			anchor: await heldAnchor(
				ctx,
				now,
				await anchorVersion(ctx, now, Date.now())
			),
			outcome: "moved" as const,
		};
	},
	returns: moveOutcomeValidator,
});

/** `check_in_event_moved` for a moved event: no event text, no day. */
async function captureMoved(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">,
	{ daysMoved, shown }: { daysMoved: number; shown: AnchorVersion }
): Promise<void> {
	await captureOutreach(
		ctx,
		"check_in_event_moved",
		card.emotionalProfileId,
		async () => {
			// What the nudge plan now says: read back, as `planEventNudge` left it.
			const planned = await ctx.db.get("follow_up_cards", card._id);
			return {
				days_moved: daysMoved,
				escalation_derived: card.escalationDerived,
				nudge_planned:
					planned?.status === "pending" && plannedNudgeGoes(planned),
				plan: await planOf(ctx, card.emotionalProfileId),
				tier: card.tier,
				version: shown,
			};
		}
	);
}
