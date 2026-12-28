import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { createConversation } from "../chat/core/conversations";
import { recentPrivateCard } from "../chat/core/privateCards";
import { reopenConversation } from "../chat/core/reopen";
import { addEvent } from "../chat/core/timeline";
import { camperName, camperTagOf } from "../lib/camperTag";
import { getXolacerProfileByProfileId } from "./read";

const EVENTS = {
	accepted: "The request was accepted",
	asked_again: "This chat is open again",
} as const;
const SAFETY_TIPS =
	"Xolacers are trained peers, not therapists. Keep your full name, number, socials and address to yourself. Need help now? Tap Get help now, the red lifebuoy at the top, any time.";

/** The two people of a Xolacer chat, as the other sees each. */
export async function membersOf(
	ctx: QueryCtx,
	chat: Doc<"xolacer_conversations">
) {
	const xolacer = await getXolacerProfileByProfileId(
		ctx,
		chat.xolacerProfileId
	);
	return [
		{
			nameShown: camperName(camperTagOf(chat)),
			profileId: chat.userProfileId,
			role: "seeker" as const,
		},
		{
			nameShown: xolacer?.displayName ?? "Xolacer",
			profileId: chat.xolacerProfileId,
			role: "xolacer" as const,
		},
	];
}

/**
 * Opens a Xolacer chat's one conversation at an accept (ADR 0015): made at the first, with a
 * member and a state row for each side, and the same one opened again at any later. The seeker
 * gets the safety tips once, ahead of the event that says so.
 * Points the chat's row at it; the caller moves that row's own status.
 */
export async function startConversation(
	ctx: MutationCtx,
	chat: Doc<"xolacer_conversations">,
	now: number
): Promise<Id<"chat_conversations">> {
	const seeker = chat.userProfileId;
	const members = await membersOf(ctx, chat);
	const again = chat.conversationId;
	const conversationId =
		again ??
		(await createConversation(ctx, {
			kind: "xolacer_chat",
			members,
			now,
			postingPolicy: "members",
		}));
	if (again) {
		await reopenConversation(ctx, again, members);
	} else {
		await ctx.db.patch("xolacer_conversations", chat._id, { conversationId });
	}
	const hadTips = await recentPrivateCard(ctx, {
		conversationId,
		kind: "safety_tips",
		profileId: seeker,
		since: 0,
	});
	const kind = again ? "asked_again" : "accepted";
	await addEvent(ctx, {
		ahead: hadTips
			? undefined
			: {
					card: { kind: "safety_tips" },
					fallbackText: SAFETY_TIPS,
					to: seeker,
				},
		conversationId,
		event: {
			actorProfileId: again ? seeker : chat.xolacerProfileId,
			kind,
		},
		fallbackText: EVENTS[kind],
		now,
	});
	return conversationId;
}
