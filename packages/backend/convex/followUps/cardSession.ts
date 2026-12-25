import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * A follow-up card's session: `undefined` when the card was opened without
 * one (an event check-in's, #1249, or a crisis in chat's, #1300), `null` when its session is gone.
 */
export function sessionOfCard(
	ctx: QueryCtx,
	card: Pick<Doc<"follow_up_cards">, "sessionId">
): Promise<Doc<"sessions"> | null | undefined> {
	return card.sessionId === undefined
		? Promise.resolve(undefined)
		: ctx.db.get("sessions", card.sessionId);
}
