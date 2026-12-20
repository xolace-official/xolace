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

const refusalToast = (card: Doc<"follow_up_cards"> | null) =>
	card?.status === "resolved" && card.userResponse !== "dismissed"
		? ALREADY_ANSWERED_TOAST
		: CHECK_IN_CLOSED_TOAST;

export type Tapped =
	| { response: AnswerAction }
	| { anchorAnswer: AnchorAnswer };

const isAnswerAction = (value: string | undefined): value is AnswerAction =>
	value === "lighter" || value === "still_here" || value === "heavier";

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
