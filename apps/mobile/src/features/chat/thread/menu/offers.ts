import type { MessageRow } from "../timeline/rows";

/** A row of the actions panel. */
export type Action = "copy" | "delete" | "edit" | "reply" | "report";

/** What can be done with a message now. */
export interface Offers {
	/** In the order they stand. */
	actions: Action[];
	/** It can be reacted to. */
	reacts: boolean;
}

/** What someone may do in a chat now, from what the server last said. */
export interface Can {
	/** Put a reaction on a message. In a chat it goes with `send`, but nobody sends to Xolace's. */
	react: boolean;
	send: boolean;
}

/** They are the server's to do. A reply waits in the outbox. */
export const needsServer = (action: Action) =>
	action === "delete" || action === "edit" || action === "report";

/** From which row on they can't be undone, and sit apart under a divider. */
export function apartFrom(actions: Action[]): number | undefined {
	const at = actions.findIndex((one) => one === "delete" || one === "report");
	return at > 0 ? at : undefined;
}

/**
 * Who can't send can't edit either, and who can't react has no strip. They can always
 * take back what they said. A message of yours that the other person doesn't have can only be
 * copied here: what else can be done with it is under it. One of theirs can be reported in any chat,
 * and after they delete it. `at` is a time by the server's clock.
 */
export function offersOf(
	{ canReply, canReport, editableUntil = 0, itemId, mine, removed }: MessageRow,
	can: Can,
	at: number
): Offers {
	const shared = canReply && itemId !== undefined;
	const all: [Action, boolean][] = [
		["reply", shared && can.send],
		["copy", !removed],
		["edit", shared && can.send && at < editableUntil],
		["delete", shared && mine],
		["report", canReport === true],
	];
	return {
		actions: all.flatMap(([one, on]) => (on ? [one] : [])),
		reacts: shared && can.react,
	};
}

/** Whether all that was offered still is. Once a message is deleted, or a chat ends, it isn't. */
export const stillOffers = (now: Offers, then: Offers) =>
	(now.reacts || !then.reacts) &&
	then.actions.every((action) => now.actions.includes(action));
