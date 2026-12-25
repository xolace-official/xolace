import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { createConversation } from "../chat/core/conversations";
import { addEvent } from "../chat/core/timeline";
import { camperName, camperTagOf } from "../lib/camperTag";
import { getXolacerProfileByProfileId } from "./read";

/**
 * A Xolacer chat's one conversation, made at its first accept (ADR 0015): the core
 * conversation, a member and a state row for each side, and the `accepted` event.
 * Points the chat's row at it; the caller moves that row's own status.
 */
export async function startConversation(
	ctx: MutationCtx,
	chat: Doc<"xolacer_conversations">,
	now: number
): Promise<Id<"chat_conversations">> {
	const xolacer = await getXolacerProfileByProfileId(
		ctx,
		chat.xolacerProfileId
	);
	const conversationId = await createConversation(ctx, {
		kind: "xolacer_chat",
		members: [
			{
				nameShown: camperName(camperTagOf(chat)),
				profileId: chat.userProfileId,
				role: "seeker",
			},
			{
				nameShown: xolacer?.displayName ?? "Xolacer",
				profileId: chat.xolacerProfileId,
				role: "xolacer",
			},
		],
		now,
		postingPolicy: "members",
	});
	await addEvent(ctx, {
		conversationId,
		event: { actorProfileId: chat.xolacerProfileId, kind: "accepted" },
		fallbackText: "The request was accepted",
		now,
	});
	await ctx.db.patch("xolacer_conversations", chat._id, { conversationId });
	return conversationId;
}
