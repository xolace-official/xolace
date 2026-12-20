import type Anthropic from "@anthropic-ai/sdk";
import { internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import type { ActionCtx } from "../../_generated/server";
import { recall } from "../../memory/gate";
import { REFLECTION_CONSOLIDATION_VERSION } from "../providers/anthropic";
import { dispatchInsightTool } from "./insightTools";

export const REFLECTION_TOOLS: Anthropic.Tool[] = [
	{
		description:
			"The person's recent emotions over time (primary + granular emotion, intensity, themes, their own words, temporal focus, timestamp), newest first. Use to spot recurring feelings and how intensity moves.",
		input_schema: { properties: {}, type: "object" },
		name: "get_emotion_timeline",
	},
	{
		description:
			"Semantically search this person's own past reflections for moments similar to a query (e.g. a theme or their own phrase). Returns matching composite memories, each with its sessionId. Use to test whether a pattern actually recurs.",
		input_schema: {
			properties: {
				query: {
					description:
						"What to look for — a theme, feeling, or the person's phrase.",
					type: "string",
				},
			},
			required: ["query"],
			type: "object",
		},
		name: "search_episodic_memory",
	},
	{
		description:
			"Recent sessions with their shape: how the mirror landed (confirmed / refined / gave up), the path chosen, the mirror text, post-session mood, and the later check-in (followUp: how it sat days after — lighter / still_here / heavier / processed / vent, or dismissed, which says nothing about mood — what they said helped, and what they reached for if it got heavier; null if none). Newest first.",
		input_schema: { properties: {}, type: "object" },
		name: "get_recent_sessions",
	},
	{
		description:
			"Post-session mood signals over recent sessions (lighter / same / heavier / unsure) with timestamps. Use to see whether sessions tend to help.",
		input_schema: { properties: {}, type: "object" },
		name: "get_mood_deltas",
	},
	{
		description:
			"Aggregate of how mirrors have landed (confirmation-state tallies) and which tones were used, across a recent window. Use to gauge what tends to resonate.",
		input_schema: { properties: {}, type: "object" },
		name: "get_confirmation_stats",
	},
	{
		description:
			"The current narrative profile you are refining, rendered whole, with its version number. Read this before writing so you build on it rather than discard it. `corrected` lists facts the person has since set right: where the profile says otherwise, write what is true now and drop the old claim.",
		input_schema: { properties: {}, type: "object" },
		name: "read_semantic_profile",
	},
	{
		description:
			"Write the new profile version. Call this exactly ONCE, at the end, after gathering evidence. Provide recurringThemes, emotionalSignatures, and trajectory (leave calibration alone). User-safe, non-clinical language.",
		input_schema: {
			properties: {
				emotionalSignatures: {
					description:
						"How their emotions tend to behave, e.g. 'anger usually masks fear; goes quiet rather than escalating'.",
					type: "string",
				},
				recurringThemes: {
					description: "What this person keeps carrying.",
					type: "string",
				},
				trajectory: {
					description: "Where things have been heading recently.",
					type: "string",
				},
			},
			type: "object",
		},
		name: "update_profile_section",
	},
];

export const WRITE_TOOL = "update_profile_section";

export const READ_TOOLS = REFLECTION_TOOLS.filter((t) => t.name !== WRITE_TOOL);

const PROFILE_WRITE_RETIRED =
	"No profile version is written for this person; write insights and emotional signatures only.";

export const PROFILE_WRITTEN = "New profile version written.";
export const PROFILE_WRITE_SKIPPED =
	"Write skipped (a data wipe is in progress, or personal memory was turned off or on during this pass).";

export async function dispatchTool(
	ctx: ActionCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	name: string,
	input: Record<string, unknown>,
	{
		runAt,
		insights,
		memoryGeneration,
		writesVersion = true,
	}: {
		runAt: number;
		insights: boolean;
		memoryGeneration?: number;
		writesVersion?: boolean;
	}
): Promise<string> {
	switch (name) {
		case "get_emotion_timeline":
			return JSON.stringify(
				await ctx.runQuery(
					internal.ai.reflectionAgent.toolQueries.getEmotionTimeline,
					{ emotionalProfileId, now: Date.now() }
				)
			);

		case "get_recent_sessions":
			return JSON.stringify(
				await ctx.runQuery(
					internal.ai.reflectionAgent.toolQueries.getRecentSessions,
					{ emotionalProfileId, now: Date.now() }
				)
			);

		case "get_mood_deltas":
			return JSON.stringify(
				await ctx.runQuery(
					internal.ai.reflectionAgent.toolQueries.getMoodDeltas,
					{ emotionalProfileId }
				)
			);

		case "get_confirmation_stats":
			return JSON.stringify(
				await ctx.runQuery(
					internal.ai.reflectionAgent.toolQueries.getConfirmationStats,
					{ emotionalProfileId }
				)
			);

		case "read_semantic_profile":
			return JSON.stringify(
				await ctx.runQuery(
					internal.ai.reflectionAgent.toolQueries.readSemanticProfile,
					{ emotionalProfileId, now: Date.now() }
				)
			);

		case "search_episodic_memory": {
			const query = typeof input.query === "string" ? input.query : "";
			if (!query.trim()) {
				return JSON.stringify({ matches: [] });
			}
			const { access } = await ctx.runQuery(internal.memory.gate.readForTurn, {
				now: Date.now(),
				profileId: emotionalProfileId,
				reader: "memoryProfileWriter",
			});
			const { matches } = await recall(ctx, access, { query });
			return JSON.stringify({
				matches: matches.map((m) => ({ sessionId: m.key, text: m.text })),
			});
		}

		case WRITE_TOOL: {
			if (!writesVersion) {
				return PROFILE_WRITE_RETIRED;
			}
			const sections: {
				recurringThemes?: string;
				emotionalSignatures?: string;
				trajectory?: string;
			} = {};
			if (
				typeof input.recurringThemes === "string" &&
				input.recurringThemes.trim()
			) {
				sections.recurringThemes = input.recurringThemes.trim();
			}
			if (
				typeof input.emotionalSignatures === "string" &&
				input.emotionalSignatures.trim()
			) {
				sections.emotionalSignatures = input.emotionalSignatures.trim();
			}
			if (typeof input.trajectory === "string" && input.trajectory.trim()) {
				sections.trajectory = input.trajectory.trim();
			}
			if (Object.keys(sections).length === 0) {
				return "No sections provided — nothing written. Provide at least one section.";
			}
			const newId = await ctx.runMutation(
				internal.semanticProfiles.createVersion,
				{
					emotionalProfileId,
					...sections,
					memoryGeneration,
					writerVersion: REFLECTION_CONSOLIDATION_VERSION,
				}
			);
			return newId ? PROFILE_WRITTEN : PROFILE_WRITE_SKIPPED;
		}

		default:
			return (
				(insights &&
					(await dispatchInsightTool(
						ctx,
						emotionalProfileId,
						name,
						input,
						runAt,
						memoryGeneration
					))) ||
				`Unknown tool: ${name}`
			);
	}
}
