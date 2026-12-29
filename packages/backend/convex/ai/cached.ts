import { ActionCache } from "@convex-dev/action-cache";
import type { FunctionReference } from "convex/server";
import { components, internal } from "../_generated/api";
import type { ClassificationResult } from "./providers/anthropic";
import type { ModerationResult } from "./providers/moderation";

const HOUR = 1000 * 60 * 60;
const DAY = 24 * HOUR;

export const moderationCache: ActionCache<
	FunctionReference<"action", "internal", { text: string }, ModerationResult>
> = new ActionCache(components.actionCache, {
	action: internal.ai.cachedActions.moderationAction,
	name: "moderation-v1",
	ttl: 48 * HOUR,
});

export const classifierCache: ActionCache<
	FunctionReference<
		"action",
		"internal",
		{ systemPrompt: string; userPrompt: string },
		ClassificationResult
	>
> = new ActionCache(components.actionCache, {
	action: internal.ai.cachedActions.classifierAction,
	// v3: v2 may hold refusals that were read as a calm entry.
	name: "classifier-v3",
	ttl: 7 * DAY,
});

export const distillerCache: ActionCache<
	FunctionReference<
		"action",
		"internal",
		{ systemPrompt: string; userPrompt: string },
		string
	>
> = new ActionCache(components.actionCache, {
	action: internal.ai.cachedActions.distillerAction,
	name: "distiller-v2",
	ttl: 30 * DAY,
});
