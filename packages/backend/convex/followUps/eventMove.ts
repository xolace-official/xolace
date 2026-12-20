import { ConvexError, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { type MutationCtx, mutation } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { calendarDay, daysFrom, isEventDate } from "../memory/eventPolicy";
import { anchoredEvent, memoryAccess, timezoneOf } from "../memory/gate";
import { moveEventOnScreen } from "../memory/items";
import { captureOutreach, planOf } from "../outreach/analytics";
import { collapseCard } from "../outreach/telegram/checkIn";
import {
	type AnchorVersion,
	anchorValidator,
	movedEventQuestions,
} from "./anchors";
import { anchorVersion } from "./eventVersion";
import { planEventNudge, plannedNudgeGoes } from "./nudgePlan";
import { heldAnchor } from "./rewrite";

const MOVE_AHEAD_DAYS = 365;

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
		const at = Date.now();
		const today = calendarDay(at, await timezoneOf(ctx, profile._id));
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
		const access = await memoryAccess(ctx, profile._id, "followUp");
		const held = await anchoredEvent(ctx, access, card.anchorItemId, at);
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
		const shown = await anchorVersion(ctx, card, at);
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
		// An event check-in's card closes unanswered, out of You's Waiting:
		// the new day gets its own fresh check-in (#1249), and `movedAt` has
		// every surface refuse an answer on this one.
		const closes = card.origin === "event_check_in";
		await ctx.db.patch("follow_up_cards", card._id, {
			...patch,
			// A check-in sent about the old day asks no return on the new one.
			checkInSentAt: undefined,
			...(closes && { movedAt: at, status: "expired" as const }),
		});
		if (closes) {
			await collapseCard(ctx, card._id);
		}
		const now = { ...card, ...patch };
		if (card.status === "pending") {
			await planEventNudge(ctx, card, date);
		}
		await captureMoved(ctx, now, {
			daysMoved: card.anchorDate ? daysFrom(card.anchorDate, date) : 0,
			shown,
		});
		return {
			anchor: await heldAnchor(ctx, now, at, await anchorVersion(ctx, now, at)),
			outcome: "moved" as const,
		};
	},
	returns: moveOutcomeValidator,
});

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
