import type Anthropic from "@anthropic-ai/sdk";
import {
	vResultValidator,
	vWorkflowId,
	WorkflowManager,
} from "@convex-dev/workflow";
import type { GenericActionCtx } from "convex/server";
import { v } from "convex/values";
import { components, internal } from "../../_generated/api";
import type { DataModel, Id } from "../../_generated/dataModel";
import { internalAction, internalMutation } from "../../_generated/server";
import { recordAnthropicCall } from "../../memory/costLedger";
import { posthog } from "../../posthog";
import { buildConsolidationSystemPrompt } from "../prompts/reflectionConsolidation";
import {
	getAnthropicClient,
	REFLECTION_CONSOLIDATION_MODEL,
	REFLECTION_CONSOLIDATION_VERSION,
	thinkingOff,
} from "../providers/anthropic";
import { INSIGHT_TOOLS } from "./insightTools";
import {
	dispatchTool,
	PROFILE_WRITE_SKIPPED,
	PROFILE_WRITTEN,
	READ_TOOLS,
	REFLECTION_TOOLS,
	WRITE_TOOL,
} from "./tools";

export const workflow = new WorkflowManager(components.workflow);

const MAX_ITERATIONS = 12;
const MAX_TOKENS = 3072;

const CONSOLIDATION_REQUEST_OPTIONS = { maxRetries: 1, timeout: 120_000 };

export const consolidationWorkflow = workflow.define({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (step, args): Promise<void> => {
		const wroteProfile: boolean = await step.runAction(
			internal.ai.reflectionAgent.consolidation.runConsolidation,
			{ emotionalProfileId: args.emotionalProfileId },
			{ retry: true }
		);
		if (wroteProfile) {
			await step.runMutation(
				internal.ai.reflectionAgent.consolidation.markConsolidated,
				{ emotionalProfileId: args.emotionalProfileId }
			);
		}

		await step.runMutation(
			internal.ai.reflectionAgent.calibration.refreshCalibration,
			{ emotionalProfileId: args.emotionalProfileId }
		);
	},
});

async function captureConsolidationFailed(
	ctx: GenericActionCtx<DataModel>,
	emotionalProfileId: Id<"emotional_profiles">,
	properties: {
		reason: "error" | "no_write";
		message?: string;
		iterations: number;
	}
): Promise<void> {
	try {
		await posthog.capture(ctx, {
			distinctId: emotionalProfileId,
			event: "reflect_consolidation_failed",
			properties: {
				writerVersion: REFLECTION_CONSOLIDATION_VERSION,
				...properties,
			},
		});
	} catch (err) {
		console.error("[reflectionConsolidation] failed to capture failure event", {
			message: err instanceof Error ? err.message : String(err),
		});
	}
}

export const runConsolidation = internalAction({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args): Promise<boolean> => {
		const { access } = await ctx.runQuery(internal.memory.gate.readForTurn, {
			now: Date.now(),
			profileId: args.emotionalProfileId,
			reader: "memoryProfileWriter",
		});
		if (!access.personalMemory) {
			return false;
		}
		const writesVersion = !(await ctx.runQuery(
			internal.memory.profile.hasMemoryProfile,
			{ profileId: args.emotionalProfileId }
		));
		const insights: boolean = await ctx.runQuery(
			internal.compounding.insightEvidence.insightsEnabled,
			{ emotionalProfileId: args.emotionalProfileId }
		);
		if (!(writesVersion || insights)) {
			return true;
		}
		const anthropic = getAnthropicClient();
		const system = buildConsolidationSystemPrompt({ insights, writesVersion });
		const tools = [
			...(writesVersion ? REFLECTION_TOOLS : READ_TOOLS),
			...(insights ? INSIGHT_TOOLS : []),
		];
		const runAt = Date.now();

		const messages: Anthropic.MessageParam[] = [
			{
				content: writesVersion
					? `Consolidate this person's emotional profile. Read the current profile first, gather evidence with the read tools, ${insights ? "write any steadiness insights that pass the bar, " : ""}then write the new version once.`
					: "Gather evidence about this person with the read tools, write any steadiness insights and emotional signatures that pass the bar, then stop.",
				role: "user",
			},
		];

		let wroteProfile = false;
		let writeRefused = false;
		let iterations = 0;

		try {
			for (let i = 0; i < MAX_ITERATIONS; i++) {
				iterations = i + 1;
				const startedAt = Date.now();
				const response = await anthropic.messages.create(
					{
						max_tokens: MAX_TOKENS,
						messages,
						model: REFLECTION_CONSOLIDATION_MODEL,
						system,
						thinking: thinkingOff(REFLECTION_CONSOLIDATION_MODEL),
						tools,
					},
					CONSOLIDATION_REQUEST_OPTIONS
				);
				await recordAnthropicCall(ctx, {
					feature: "memory_profile",
					model: REFLECTION_CONSOLIDATION_MODEL,
					profileId: args.emotionalProfileId,
					response,
					startedAt,
				});

				messages.push({ content: response.content, role: "assistant" });

				if (response.stop_reason !== "tool_use") {
					break;
				}

				const toolResults: Anthropic.ToolResultBlockParam[] = [];
				for (const block of response.content) {
					if (block.type !== "tool_use") {
						continue;
					}
					const result = await dispatchTool(
						ctx,
						args.emotionalProfileId,
						block.name,
						block.input as Record<string, unknown>,
						{
							insights,
							memoryGeneration: access.generation,
							runAt,
							writesVersion,
						}
					);
					if (block.name === WRITE_TOOL) {
						wroteProfile ||= result === PROFILE_WRITTEN;
						writeRefused ||= result === PROFILE_WRITE_SKIPPED;
					}
					toolResults.push({
						content: result,
						tool_use_id: block.id,
						type: "tool_result",
					});
				}

				messages.push({ content: toolResults, role: "user" });

				if (wroteProfile || writeRefused) {
					break;
				}
			}
		} catch (err) {
			await captureConsolidationFailed(ctx, args.emotionalProfileId, {
				iterations,
				message: err instanceof Error ? err.message : String(err),
				reason: "error",
			});
			throw err;
		}

		if (insights) {
			await ctx.runMutation(internal.compounding.insightStore.endRun, {
				emotionalProfileId: args.emotionalProfileId,
				runAt,
			});
			await ctx.runMutation(internal.memory.signatures.endSignatureRun, {
				emotionalProfileId: args.emotionalProfileId,
				runAt,
			});
		}

		if (!writesVersion) {
			return true;
		}
		if (!(wroteProfile || writeRefused)) {
			console.warn("[reflectionConsolidation] loop ended without a write", {
				emotionalProfileId: args.emotionalProfileId,
			});
			await captureConsolidationFailed(ctx, args.emotionalProfileId, {
				iterations,
				reason: "no_write",
			});
		}
		return wroteProfile;
	},
	returns: v.boolean(),
});

export const markConsolidated = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, args) => {
		const profile = await ctx.db.get(
			"emotional_profiles",
			args.emotionalProfileId
		);
		if (!profile || profile.dataWipeInProgress === true) {
			return null;
		}
		await ctx.db.patch("emotional_profiles", args.emotionalProfileId, {
			lastConsolidationAt: Date.now(),
		});
		await posthog.capture(ctx, {
			distinctId: args.emotionalProfileId,
			event: "reflect_consolidation_written",
			properties: { writerVersion: REFLECTION_CONSOLIDATION_VERSION },
		});
		return null;
	},
});

export const onConsolidationComplete = internalMutation({
	args: {
		context: v.any(),
		result: vResultValidator,
		workflowId: vWorkflowId,
	},
	handler: async (ctx, args) => {
		await workflow.cleanup(ctx, args.workflowId);
		return null;
	},
});
