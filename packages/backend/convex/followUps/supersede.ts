import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { collapseCard } from "../outreach/telegram/checkIn";
import { cancelFollowUpWorkflow } from "./cadence";

/** Closes a card that a newer one takes the place of, with its nudges and its Telegram ask. */
export async function supersedeCard(
	ctx: MutationCtx,
	card: Doc<"follow_up_cards">
): Promise<void> {
	await cancelFollowUpWorkflow(ctx, card.workflowId);
	await ctx.db.patch("follow_up_cards", card._id, { status: "superseded" });
	await collapseCard(ctx, card._id);
}
