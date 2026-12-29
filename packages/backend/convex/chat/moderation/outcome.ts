import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../../_generated/server";
import { accountDeleted } from "../../outreach/router";
import { type Membership, membershipOf } from "../core/conversations";
import { messageById } from "../core/delivery";
import { isLocked } from "../core/lock";
import { givePrivateCard, lastItemFor } from "../core/timeline";
import { markUnreadFor } from "../core/unread";
import { composerOf, standingOf } from "../policy";
import type { Card } from "../validators";
import { isBanned } from "./restrictions";

/**
 * What the two in a chat are told once a report of one by the other is closed: each a card for
 * their eyes only (`docs/plan/chat-v1.md` §5.5). Neither says that there was a report to the one it
 * was of, or what was done to the one who made it.
 */

type Report = Doc<"moderation_reports">;

/** What a build that doesn't know the card shows. */
const WARNING =
	"Something you sent in this chat broke our chat rules. If it happens again, we may stop you sending messages for a while.";
const OUTCOME = {
	acted:
		"Thank you for telling us. A person at Xolace read your report and acted on it. We can't share what we did.",
	reviewed:
		"Thank you for telling us. A person at Xolace read it. We can't share what we decided.",
	worry:
		"Thank you for looking out for them. We can't share what happens next. If they're in danger now, ask them to call their local emergency number.",
} as const;
export type Outcome = keyof typeof OUTCOME;

/** This person's chat that the report was made in, if they can open it. */
export async function openTo(
	ctx: QueryCtx,
	{ conversationId }: Report,
	profileId: Id<"emotional_profiles"> | undefined
): Promise<Membership | null> {
	return conversationId &&
		profileId &&
		!(await isBanned(ctx, profileId)) &&
		!(await accountDeleted(ctx, profileId))
		? await membershipOf(ctx, conversationId, profileId)
		: null;
}

/** Puts it last in their timeline, with a dot on the chat's row in their list and nothing more. */
async function give(
	ctx: MutationCtx,
	who: Membership,
	{ card, fallbackText, now }: { card: Card; fallbackText: string; now: number }
): Promise<void> {
	const last = await lastItemFor(ctx, who);
	await givePrivateCard(ctx, {
		beside: last ?? {
			conversationId: who.conversation._id,
			createdAt: now,
			seq: who.member.joinedAtSeq,
		},
		card,
		fallbackText,
		now,
		to: who.member.profileId,
	});
	await markUnreadFor(ctx, who);
}

/** Tells the one reported that something they sent broke the rules. */
export async function warn(
	ctx: MutationCtx,
	who: Membership,
	now: number
): Promise<void> {
	const { state } = await composerOf(ctx, who, now);
	await give(ctx, who, {
		card: { canGoOn: state === "can_send", kind: "warning" },
		fallbackText: WARNING,
		now,
	});
}

/**
 * Whether anyone could see that Xolace acted in the chat, whatever this decision is: the message is
 * down, or the chat is locked.
 */
export async function hasActed(
	ctx: QueryCtx,
	{ conversationId, itemId }: Report
): Promise<boolean> {
	const item = itemId && (await messageById(ctx, itemId));
	return (
		(item ? item.hidden !== undefined : false) ||
		(conversationId ? await isLocked(ctx, conversationId) : false)
	);
}

/** The one who reported, where they are told what came of it. The check's own has nobody. */
export const reporterIn = (
	ctx: QueryCtx,
	report: Report
): Promise<Membership | null> => openTo(ctx, report, report.reporterProfileId);

/** What they are told. How a worry about someone's safety closed says nothing of them. */
export const outcomeOf = ({ reason }: Report, acted: boolean): Outcome => {
	if (reason === "safety_concern") {
		return "worry";
	}
	return acted ? "acted" : "reviewed";
};

/** Tells whoever reported it, once. False when there is nobody to tell, or nowhere. */
export async function tellReporter(
	ctx: MutationCtx,
	report: Report,
	{ acted, endsChat, now }: { acted: boolean; endsChat: boolean; now: number }
): Promise<boolean> {
	const who = await reporterIn(ctx, report);
	if (!who || report.reporterToldAt !== undefined) {
		return false;
	}
	// Blocking the other ends it too.
	const isOver =
		endsChat || (await standingOf(ctx, who.conversation)) === "closed";
	const outcome = outcomeOf(report, acted);
	await give(ctx, who, {
		card: {
			canGoOn: !isOver,
			kind: "report_outcome",
			outcome,
		},
		fallbackText: OUTCOME[outcome],
		now,
	});
	return true;
}
