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

const LIGHT_MAX_TOKENS = 256;

export const onSessionComplete = internalAction({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, args) => {
		const key = args.emotionalProfileId;
		const { access } = await ctx.runQuery(internal.memory.gate.readForTurn, {
			now: Date.now(),
			profileId: args.emotionalProfileId,
			reader: "memoryProfileWriter",
		});
		if (!access.personalMemory) {
			return;
		}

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

async function startConsolidation(
	ctx: ActionCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	const { ok } = await rateLimiter.limit(ctx, "reflectionConsolidation", {
		key: emotionalProfileId,
	});
	if (!ok) {
		return;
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

export const runOnUpgrade = internalAction({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		await startConsolidation(ctx, emotionalProfileId);
		return null;
	},
	returns: v.null(),
});
