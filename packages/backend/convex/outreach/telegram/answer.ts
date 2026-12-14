import type { Doc } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { type AnchorAnswer, answerReading } from "../../followUps/anchors";
import { resolveCardCore } from "../../followUps/resolve";
import {
	type AnswerAction,
	isCarefulCheckIn,
	NO_REPLY,
	offeredAnswers,
	refuseTap,
	type TapReply,
	type TapTarget,
	tappedCheckIn,
	tierOf,
} from "./checkIn";
import { ALREADY_ANSWERED_TOAST, CHECK_IN_CLOSED_TOAST } from "./copy";

/**
 * Answering a check-in by tapping in Telegram (#769). Only the answers the
 * buttons offer: the feeling ones, and once revealed an anchored check-in's
 * own (#1112). Changing an answer, `processed`, `vent`, `dismissed` and It
 * got moved stay in the app.
 */

/**
 * Why a tap can't answer this card: it already has an answer (from the app,
 * any response but a dismiss, or from here), or it closed.
 */
const refusalToast = (card: Doc<"follow_up_cards"> | null) =>
	card?.status === "resolved" && card.userResponse !== "dismissed"
		? ALREADY_ANSWERED_TOAST
		: CHECK_IN_CLOSED_TOAST;

/** What was tapped: a feeling answer, or an anchor's answer by its key. */
export type Tapped =
	| { response: AnswerAction }
	| { anchorAnswer: AnchorAnswer };

const isAnswerAction = (value: string | undefined): value is AnswerAction =>
	value === "lighter" || value === "still_here" || value === "heavier";

/**
 * The response a tap resolves with, or null for one this check-in never
 * offered. An anchor's answer reads as its own response (It got moved as
 * none), and only on a check-in that may show anchors: a careful one never
 * does.
 */
function responseOf(
	tapped: Tapped,
	tier: Doc<"follow_up_cards">["tier"],
	card: Doc<"follow_up_cards">
): AnswerAction | null {
	if ("response" in tapped) {
		return offeredAnswers(tier).includes(tapped.response)
			? tapped.response
			: null;
	}
	const reading = answerReading(tapped.anchorAnswer);
	return isAnswerAction(reading) &&
		!isCarefulCheckIn(tier, card) &&
		offeredAnswers(tier).includes(reading)
		? reading
		: null;
}

/**
 * An answer tap. On a live check-in it resolves the card through the shared
 * core (source `telegram`), which collapses the message to the answer line.
 * An anchor's answer goes with the response it reads as: the core keeps it
 * while the card still takes it (an event's in either version, so a button
 * from before midnight still answers after it), else drops it and the
 * response alone counts (the anchor forgotten, or memory turned off, since
 * the reveal). The first answer wins, from the app or here: a later tap gets
 * "Already answered", a tap on a dismissed, expired or superseded card the
 * closed toast, and both get the collapse again. A tap naming anything but
 * this chat's own check-in, or an answer it never offered, does nothing.
 */
export async function answer(
	ctx: MutationCtx,
	args: TapTarget & { tapped: Tapped }
): Promise<TapReply> {
	const tapped = await tappedCheckIn(ctx, args);
	if (!tapped) {
		return NO_REPLY;
	}
	const { card, delivery, outreach } = tapped;
	const response =
		card && responseOf(args.tapped, tierOf(outreach, card), card);
	if (card && !response) {
		return NO_REPLY;
	}
	if (!(card && response && delivery.checkInOpen)) {
		return await refuseTap(ctx, tapped, refusalToast(card));
	}
	const outcome = await resolveCardCore(ctx, {
		cardId: card._id,
		profileId: args.profileId,
		response,
		source: "telegram",
		...("anchorAnswer" in args.tapped && {
			anchorAnswer: args.tapped.anchorAnswer,
		}),
	});
	switch (outcome) {
		case "accepted":
			// No toast: the AI reply that follows is the acknowledgement (#770).
			return {
				answered: { cardId: card._id, response },
				edits: [],
			};
		case "not_found":
			return NO_REPLY;
		default:
			return await refuseTap(ctx, tapped, refusalToast(card));
	}
}
