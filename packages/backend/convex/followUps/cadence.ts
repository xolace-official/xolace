import { type WorkflowId, WorkflowManager } from "@convex-dev/workflow";
import { components, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import type { followUpCadence } from "../lib/followUpCadence";

/** A follow-up card's workflow: its two nudges, then its expiry (`followUps.followUpWorkflow`). */
export const workflow = new WorkflowManager(components.workflow);

export async function startFollowUpCadence(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	cadence: Pick<
		ReturnType<typeof followUpCadence>,
		"expiryMs" | "stage1Ms" | "stage2Ms"
	>,
	sessionId?: Id<"sessions">
): Promise<WorkflowId> {
	return await workflow.start(
		ctx,
		internal.followUps.followUpWorkflow,
		{
			emotionalProfileId,
			expiryMs: cadence.expiryMs,
			...(sessionId ? { sessionId } : {}),
			stage1Ms: cadence.stage1Ms,
			stage2Ms: cadence.stage2Ms,
		},
		{ context: {}, onComplete: internal.followUps.onFollowUpComplete }
	);
}

export async function cancelFollowUpWorkflow(
	ctx: MutationCtx,
	workflowId: WorkflowId | undefined
): Promise<void> {
	if (workflowId === undefined) {
		return;
	}
	try {
		await workflow.cancel(ctx, workflowId);
	} catch {
		// Already terminal — nothing to cancel.
	}
}
