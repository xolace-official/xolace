import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { unreadAnnouncements } from "./core/announcements";
import { unreadInAll } from "./core/unread";

/**
 * The number on the app's icon: the same in the app and in every push (`docs/plan/chat-v1.md` §4).
 * `except`: the conversation they are reading.
 */
export const badgeOf = async (
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	except?: Id<"chat_conversations">
): Promise<number> =>
	(await unreadAnnouncements(ctx, profileId, except)) +
	(await unreadInAll(ctx, profileId, except));
