import { type ObjectType, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
} from "../_generated/server";
import { captureXolacerChat } from "../xolacers/analytics";
import { blockIn } from "../xolacers/lifecycle";
import { pauseIfReported } from "../xolacers/pause";
import {
	counterpartOf,
	type Membership,
	membershipOf,
} from "./core/conversations";
import { latestMessage, othersMessage } from "./core/evidence";
import { countReport, reportText, requireShortKey } from "./limits";
import {
	chatNotFound,
	messageNotHeld,
	messageUnavailable,
	requireChat,
} from "./live";
import {
	isSaidAlready,
	openReport,
	reportSentAs,
	tellOfConcern,
} from "./moderation/reports";
import { canBeShown } from "./moderation/snapshots";
import { memberReasonValidator } from "./moderation/validators";

/** A report by one of the two in a chat, about the other (`docs/plan/chat-v1.md` §5.4). */

const personArgs = {
	/** Blocks them too, with the report or not at all. */
	alsoBlock: v.boolean(),
	/** Who the phone reported as (`requireChat`). */
	clerkUserId: v.optional(v.string()),
	/** The phone's key for this one: sent again, it is the same report. */
	clientId: v.string(),
	conversationId: v.id("chat_conversations"),
	/** For `something_else`, which needs it. With another reason it isn't kept. */
	otherText: v.optional(v.string()),
	reason: memberReasonValidator,
};
const itemArgs = { ...personArgs, itemId: v.id("chat_items") };
const args = { ...personArgs, itemId: v.optional(v.id("chat_items")) };
type Args = ObjectType<typeof args>;

/** The message it is about, or the latest there is, and who is reported. */
async function aboutWhat(
	ctx: MutationCtx,
	membership: Membership,
	itemId: Args["itemId"],
	now: number
): Promise<{
	anchor: Doc<"chat_items"> | null;
	other: Doc<"chat_members">;
}> {
	const other = await counterpartOf(ctx, membership);
	if (!other) {
		throw chatNotFound();
	}
	const { _id } = membership.conversation;
	if (!itemId) {
		return { anchor: await latestMessage(ctx, _id), other };
	}
	const anchor = await othersMessage(ctx, membership, itemId);
	if (!anchor) {
		throw messageUnavailable();
	}
	if (!(await canBeShown(ctx, anchor, now))) {
		throw messageNotHeld();
	}
	return { anchor, other };
}

/**
 * Keeps what was reported before anything it leads to can change it, and tells the other person
 * nothing. In any chat the caller can read, whatever stops them writing there.
 */
export const file = internalMutation({
	args,
	handler: async (
		ctx,
		{ alsoBlock, clerkUserId, clientId, conversationId, itemId, ...said }
	) => {
		requireShortKey(clientId);
		const { profile } = await requireChat(ctx, clerkUserId);
		// First, or a phone that lost the answer could be told that the chat isn't there.
		if (await reportSentAs(ctx, profile._id, clientId)) {
			return null;
		}
		const membership = await membershipOf(ctx, conversationId, profile._id);
		if (!membership) {
			throw chatNotFound();
		}
		const now = Date.now();
		const { anchor, other } = await aboutWhat(ctx, membership, itemId, now);
		const { reason } = said;
		if (reason === "outside_role" && other.role !== "xolacer") {
			throw new Error("Only a Xolacer has a role to act outside");
		}
		const report = {
			clientId,
			conversationId,
			itemId,
			latestItemId: itemId ? undefined : anchor?._id,
			otherText: reportText(said),
			priority: other.role === "xolacer" ? "xolacer" : "normal",
			reason,
			reporterProfileId: profile._id,
			source: "member",
			subjectProfileId: other.profileId,
		} as const;
		if (!(await isSaidAlready(ctx, report))) {
			if (reason !== "safety_concern") {
				await countReport(ctx, profile._id);
			}
			const reportId = await openReport(ctx, report, { anchor, now });
			if (reason === "safety_concern") {
				await tellOfConcern(ctx, reportId, report, now);
			} else {
				// A crisis, in any form, sends no event.
				await captureXolacerChat(ctx, "chat_report_submitted", profile._id, {
					also_block: alsoBlock,
					reason,
				});
			}
			await pauseIfReported(ctx, other.profileId, now);
		}
		if (alsoBlock) {
			await blockIn(ctx, conversationId, profile._id);
		}
		return null;
	},
	returns: v.null(),
});

/**
 * Reports a message of the other person's. An action, so that it is made now or not at all
 * (`requestNow`): the phone keeps what they wrote, and says that it didn't go.
 */
export const reportItem = action({
	args: itemArgs,
	handler: async (ctx, item): Promise<null> =>
		await ctx.runMutation(internal.chat.reports.file, item),
	returns: v.null(),
});

/** The same of the person, with the latest of the chat. */
export const reportPerson = action({
	args: personArgs,
	handler: async (ctx, person): Promise<null> =>
		await ctx.runMutation(internal.chat.reports.file, person),
	returns: v.null(),
});
