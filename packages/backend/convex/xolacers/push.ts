import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import {
	internalMutation,
	type MutationCtx,
	type QueryCtx,
} from "../_generated/server";
import { membersOf } from "../chat/core/conversations";
import { isMuted, markPushed, stateFor } from "../chat/core/unread";
import { listenerOf, openTo, pushTo } from "../chat/push";
import { messageNotificationSuppressed } from "../lib/chatNotifications";
import { requestLapsed } from "../lib/conversationGating";
import { ensureCamperName } from "./camperNames";
import { getXolacerProfileByProfileId, hasBoth } from "./read";

/** What a Xolacer chat pushes beside its messages, to builds with Chat v1 in them (`chat/push.ts`). */

type Row = Doc<"xolacer_conversations">;

const requestPushValidator = v.union(
	v.literal("chat_request"),
	v.literal("chat_accepted"),
	v.literal("chat_declined"),
	v.literal("chat_expired")
);
export type RequestPushType = Infer<typeof requestPushValidator>;

/** Whom it is for, who it is from, and the chat a tap opens. Null once it is no longer true. */
async function newsOf(
	ctx: MutationCtx,
	row: Row,
	type: RequestPushType
): Promise<{
	conversationId?: Id<"chat_conversations">;
	name?: string;
	profileId: Id<"emotional_profiles">;
} | null> {
	const { answerShownAt, status, unseenAnswer, userProfileId } = row;
	switch (type) {
		case "chat_request":
			return status === "requested" &&
				hasBoth(row) &&
				!requestLapsed(row, Date.now())
				? {
						name: await ensureCamperName(ctx, row),
						profileId: row.xolacerProfileId,
					}
				: null;
		case "chat_accepted":
			return await acceptedNews(ctx, row);
		case "chat_declined":
		case "chat_expired":
			return `chat_${unseenAnswer}` === type && answerShownAt === undefined
				? { profileId: userProfileId }
				: null;
		default:
			return type satisfies never;
	}
}

async function acceptedNews(
	ctx: QueryCtx,
	{ conversationId, status, userProfileId, xolacerProfileId }: Row
) {
	if (
		!(
			status === "open" &&
			conversationId &&
			(await openTo(ctx, conversationId, userProfileId))
		)
	) {
		return null;
	}
	const xolacer = await getXolacerProfileByProfileId(ctx, xolacerProfileId);
	return {
		conversationId,
		name: xolacer?.displayName ?? "Xolacer",
		profileId: userProfileId,
	};
}

/** A request, to its Xolacer, or the answer to one, to who asked. No mute stands in its way. */
export const answer = internalMutation({
	args: {
		requestId: v.id("xolacer_conversations"),
		type: requestPushValidator,
	},
	handler: async (ctx, { requestId, type }) => {
		const row = await ctx.db.get("xolacer_conversations", requestId);
		const news = row && (await newsOf(ctx, row, type));
		const listener = news && (await listenerOf(ctx, news.profileId));
		if (listener) {
			await pushTo(ctx, listener, {
				about: news.name,
				data: { conversationId: news.conversationId, requestId },
				once: requestId,
				type,
			});
		}
		return null;
	},
	returns: v.null(),
});

/**
 * One of the two picked their resting chat back up. The number on the icon doesn't move, so where a
 * message would only move that, nothing goes out.
 */
export const pickedBackUp = internalMutation({
	args: {
		by: v.id("emotional_profiles"),
		conversationId: v.id("chat_conversations"),
		/** The event that says so in the chat. */
		itemId: v.id("chat_items"),
	},
	handler: async (ctx, { by, conversationId, itemId }) => {
		const members = await membersOf(ctx, conversationId);
		const them = members.find(({ profileId }) => profileId === by);
		const other = members.find(({ profileId }) => profileId !== by);
		if (!(them && other)) {
			return null;
		}
		const membership = await openTo(ctx, conversationId, other.profileId);
		const state = await stateFor(ctx, conversationId, other.profileId);
		const now = Date.now();
		if (
			membership?.conversation.status !== "open" ||
			!state ||
			isMuted(state, now) ||
			messageNotificationSuppressed(state.lastPushedAt, now)
		) {
			return null;
		}
		const listener = await listenerOf(ctx, other.profileId);
		const sent =
			listener &&
			(await pushTo(ctx, listener, {
				about: them.nameShown,
				data: { conversationId },
				once: conversationId,
				type: "chat_picked_back_up",
			}));
		if (sent) {
			await markPushed(ctx, state, now, itemId);
		}
		return null;
	},
	returns: v.null(),
});
