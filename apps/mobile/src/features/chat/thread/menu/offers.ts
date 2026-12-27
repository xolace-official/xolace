import type { MessageRow } from "../timeline/rows";

/**
 * A row of the actions panel. #1309 adds Edit and Delete for everyone, #1315 Report. Those two that
 * can't be undone sit apart, under a divider.
 */
export type Action = "copy" | "reply";

/** What can be done with a message now. */
export interface Offers {
	/** In the order they stand. */
	actions: Action[];
	/** It can be reacted to. */
	reacts: boolean;
}

/**
 * `canSend`: who can't send can't react either, so there is no strip then. A message of yours that
 * the other person doesn't have can only be copied here: what else can be done with it is under it.
 */
export function offersOf(
	{ canReply, itemId, removed }: MessageRow,
	canSend: boolean
): Offers {
	const shared = canSend && canReply && itemId !== undefined;
	const actions: Action[] = removed ? [] : ["copy"];
	return { actions: shared ? ["reply", ...actions] : actions, reacts: shared };
}

/** Whether all that was offered still is. Once a message is deleted, or a chat ends, it isn't. */
export const stillOffers = (now: Offers, then: Offers) =>
	(now.reacts || !then.reacts) &&
	then.actions.every((action) => now.actions.includes(action));
