import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { type ActionCtx, internalAction } from "../../_generated/server";
import { rateLimiter } from "../../lib/rateLimits";
import { recordAnthropicCall } from "../../memory/costLedger";
import { posthog } from "../../posthog";
import {
	buildLightPassPrompt,
	parseLightPassResponse,
} from "../prompts/reflectionLight";
import {
	extractTextFromResponse,
	getAnthropicClient,
	REFLECTION_LIGHT_MODEL,
	REFLECTION_LIGHT_VERSION,
	thinkingOff,
} from "../providers/anthropic";
import { workflow } from "./consolidation";

// =============================================================
// Reflection Agent — ORCHESTRATOR / TRIGGER (Cognition Layer Phase 3).
//
// Scheduled off the critical path from sessions.completePath /
// completeSession (a sibling of profileStats.updateAfterSession). Runs the
// post-session LIGHT PASS (single Haiku call, refreshes trajectory; skipped
// once the user has a memory profile, #1086), then
// checks the activity gate and, if due, starts the durable CONSOLIDATION
// workflow. Every step is best-effort — this is background work and must
// never throw into a completion path or block a live mirror.
//
// The backing internalQueries (light-pass context, consolidation gate) live
// in triggerQueries.ts.
//
// No "use node": the Anthropic SDK is fetch-based (same as followUps.ts).
// =============================================================

const LIGHT_MAX_TOKENS = 256;

/**
 * Entry point scheduled from the completion mutations. Light pass first, then
 * conditional consolidation. Both wrapped so a failure in one never blocks the
 * other and nothing ever throws back into the scheduler.
 */
export const onSessionComplete = internalAction({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const key = args.emotionalProfileId;
		// Personal memory off: no memory profile is written at all (#1075).
		const { access } = await ctx.runQuery(internal.memory.gate.readForTurn, {
			now: Date.now(),
			profileId: args.emotionalProfileId,
			reader: "memoryProfileWriter",
		});
		if (!access.personalMemory) {
			return;
		}

		// ── Light pass: refresh the trajectory line ──────────────────
		// Not once their readers get the memory profile (#1086): none sees
		// the semantic profile's trajectory then, so the call would buy nothing.
		try {
			const retired: boolean = await ctx.runQuery(
				internal.memory.profile.hasMemoryProfile,
				{ profileId: args.emotionalProfileId }
			);
			const { ok }: { ok: boolean } = retired
				? { ok: false }
				: await rateLimiter.limit(ctx, "reflectionLightPass", { key });
			if (ok) {
				const lightCtx = await ctx.runQuery(
					internal.ai.reflectionAgent.triggerQueries.getLightPassContext,
					{
						emotionalProfileId: args.emotionalProfileId,
						now: Date.now(),
						sessionId: args.sessionId,
					}
				);
				const prompt = buildLightPassPrompt(lightCtx);
				const anthropic = getAnthropicClient();
				// Read before the call: the ledger keeps a call after a wipe by it.
				const startedAt = Date.now();
				const response = await anthropic.messages.create({
					max_tokens: LIGHT_MAX_TOKENS,
					messages: [{ content: prompt.user, role: "user" }],
					model: REFLECTION_LIGHT_MODEL,
					system: prompt.system,
					thinking: thinkingOff(REFLECTION_LIGHT_MODEL),
				});
				await recordAnthropicCall(ctx, {
					feature: "memory_profile",
					model: REFLECTION_LIGHT_MODEL,
					profileId: args.emotionalProfileId,
					response,
					startedAt,
				});
				const parsed = parseLightPassResponse(
					extractTextFromResponse(response)
				);
				if (parsed) {
					// Dropped if memory was turned off or on since it was read.
					await ctx.runMutation(internal.semanticProfiles.updateTrajectory, {
						emotionalProfileId: args.emotionalProfileId,
						memoryGeneration: access.generation,
						trajectory: parsed.trajectory,
						writerVersion: REFLECTION_LIGHT_VERSION,
					});
					await posthog.capture(ctx, {
						distinctId: args.emotionalProfileId,
						event: "reflect_light_pass",
						properties: { writerVersion: REFLECTION_LIGHT_VERSION },
					});
				}
			}
		} catch (err) {
			console.error("[reflectionAgent] light pass failed", {
				message: err instanceof Error ? err.message : String(err),
				sessionId: args.sessionId,
			});
		}

		// ── Consolidation gate: maybe start the deep pass ────────────
		try {
			const { due } = await ctx.runQuery(
				internal.ai.reflectionAgent.triggerQueries.getConsolidationGate,
				{ emotionalProfileId: args.emotionalProfileId, now: Date.now() }
			);
			if (!due) {
				return;
			}

			await startConsolidation(ctx, args.emotionalProfileId);
		} catch (err) {
			console.error("[reflectionAgent] consolidation trigger failed", {
				emotionalProfileId: args.emotionalProfileId,
				message: err instanceof Error ? err.message : String(err),
			});
		}
	},
});

/** Start the deep pass, within the per-user token budget. */
async function startConsolidation(
	ctx: ActionCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	const { ok } = await rateLimiter.limit(ctx, "reflectionConsolidation", {
		key: emotionalProfileId,
	});
	if (!ok) {
		return; // per-user token budget spent for today
	}

	await workflow.start(
		ctx,
		internal.ai.reflectionAgent.consolidation.consolidationWorkflow,
		{ emotionalProfileId },
		{
			context: {},
			onComplete:
				internal.ai.reflectionAgent.consolidation.onConsolidationComplete,
		}
	);
}

/**
 * Upgrading to Xolace+ runs the pass once, so insights arrive without waiting
 * for the activity gate (#525). Scheduled by premium.onEntitlementActivated.
 */
export const runOnUpgrade = internalAction({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		await startConsolidation(ctx, emotionalProfileId);
		return null;
	},
	returns: v.null(),
});
