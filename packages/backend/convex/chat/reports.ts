import { type ObjectType, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	type MutationCtx,
} from "../_generated/server";
import { captureXolacerChat } from "../xolacers/analytics";
import { blockPair } from "../xolacers/moves";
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

/** What every report says, whatever it is about. */
export const saidArgs = {
	/** Blocks them too, with the report or not at all. */
	alsoBlock: v.boolean(),
	/** Who the phone reported as (`requireChat`). */
	clerkUserId: v.optional(v.string()),
	/** The phone's key for this one: sent again, it is the same report. */
	clientId: v.string(),
	/** For `something_else`, which needs it. With another reason it isn't kept. */
	otherText: v.optional(v.string()),
	reason: memberReasonValidator,
};
const personArgs = { ...saidArgs, conversationId: v.id("chat_conversations") };
const itemArgs = { ...personArgs, itemId: v.id("chat_items") };

/** Who is reported, and what of: a message, a chat with them, or their page. */
interface About {
	/** The message it is about, or the chat's latest. */
	anchor?: Doc<"chat_items"> | null;
	conversationId?: Id<"chat_conversations">;
	itemId?: Id<"chat_items">;
	other: Pick<Doc<"chat_members">, "profileId" | "role">;
	page?: Doc<"moderation_snapshots">["page"];
}

/**
 * Keeps what was reported before anything it leads to can change it, and tells the other person
 * nothing. `find` says what the caller may report, and refuses the rest.
 */
export async function fileReport(
	ctx: MutationCtx,
	{ alsoBlock, clerkUserId, clientId, ...said }: ObjectType<typeof saidArgs>,
	find: (callerId: Id<"emotional_profiles">, now: number) => Promise<About>
): Promise<void> {
	requireShortKey(clientId);
	const { profile } = await requireChat(ctx, clerkUserId);
	// First, or a phone that lost the answer could be told that the chat isn't there.
	if (await reportSentAs(ctx, profile._id, clientId)) {
		return;
	}
	const now = Date.now();
	const { anchor, conversationId, itemId, other, page } = await find(
		profile._id,
		now
	);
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
		const reportId = await openReport(ctx, report, { anchor, now, page });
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
		await blockPair(ctx, {
			blocked: other.profileId,
			blocker: profile._id,
			now,
		});
	}
}

/** Of a message: the other person's, and still held if it was removed. */
async function reportedMessage(
	ctx: MutationCtx,
	membership: Membership,
	itemId: Id<"chat_items">,
	now: number
): Promise<Doc<"chat_items">> {
	const item = await othersMessage(ctx, membership, itemId);
	if (!item) {
		throw messageUnavailable();
	}
	if (!(await canBeShown(ctx, item, now))) {
		throw messageNotHeld();
	}
	return item;
}

/** In any chat the caller can read, whatever stops them writing there. */
export const file = internalMutation({
	args: { ...personArgs, itemId: v.optional(v.id("chat_items")) },
	handler: async (ctx, { conversationId, itemId, ...said }) => {
		await fileReport(ctx, said, async (callerId, now) => {
			const membership = await membershipOf(ctx, conversationId, callerId);
			const other = membership && (await counterpartOf(ctx, membership));
			if (!other) {
				throw chatNotFound();
			}
			const anchor = itemId
				? await reportedMessage(ctx, membership, itemId, now)
				: await latestMessage(ctx, conversationId);
			return { anchor, conversationId, itemId, other };
		});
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
