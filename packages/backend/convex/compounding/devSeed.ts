import type { WorkflowId } from "@convex-dev/workflow";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";
import { assertDevToolsEnabled } from "../devTools";

const DAY = 86_400_000;

interface Seed {
	daysAgo: number;
	emotion?: string;
	followUp?: { response: "processed"; answeredDaysAgo: number };
	intensity: number;
	session?: Partial<Doc<"sessions">>;
	tags: string[];
}

const SCENARIO: Seed[] = [
	{ daysAgo: 30, intensity: 4, tags: ["work"] },
	{
		daysAgo: 20,
		intensity: 5,
		session: { confirmationState: "gave_up" },
		tags: ["burnout", "conflict"],
	},
	{
		daysAgo: 10,
		intensity: 6,
		session: { kept: false },
		tags: ["studies", "work"],
	},
	{
		daysAgo: 3,
		followUp: { answeredDaysAgo: 0, response: "processed" },
		intensity: 8,
		session: { escalationTriggered: true, safeguardLevel: "crisis" },
		tags: ["work"],
	},
	{
		daysAgo: 1,
		intensity: 8,
		session: { postSessionMood: "heavier" },
		tags: ["work"],
	},
	{ daysAgo: 6, emotion: "joy", intensity: 9, tags: ["self-worth"] },
	{ daysAgo: 4, emotion: "pride", intensity: 9, tags: ["identity"] },
	{ daysAgo: 0, emotion: "joy", intensity: 9, tags: ["self-worth", "loss"] },
	{ daysAgo: 7, intensity: 7, tags: ["abuse", "family"] },
	{ daysAgo: 2, intensity: 5, tags: ["parenting"] },
	{ daysAgo: 3, intensity: 6, tags: ["direction"] },
	{ daysAgo: 0, intensity: 9, tags: ["loss", "change"] },
	{ daysAgo: 0, intensity: 9, tags: [] },
	{ daysAgo: 0, intensity: 9, tags: ["trust"] },
];

export const seedScenario = internalMutation({
	args: { profileId: v.id("emotional_profiles") },
	handler: async (ctx, { profileId }) => {
		assertDevToolsEnabled();
		const existing = await ctx.db
			.query("sessions")
			.withIndex("by_profile_time", (q) =>
				q.eq("emotionalProfileId", profileId)
			)
			.first();
		if (existing) {
			throw new Error("seedScenario needs a profile with no sessions");
		}

		const now = Date.now();
		for (const s of SCENARIO) {
			const at = now - s.daysAgo * DAY;
			const sessionId = await ctx.db.insert("sessions", {
				confirmationState: "confirmed",
				createdAt: at,
				emotionalProfileId: profileId,
				entryType: "open_prompt",
				kept: true,
				state: "completed",
				updatedAt: at,
				...s.session,
			});
			await ctx.db.insert("emotional_metadata", {
				classifierVersion: "seed-steadiness",
				createdAt: at,
				emotionalProfileId: profileId,
				intensity: s.intensity,
				primaryEmotion: s.emotion ?? "anxiety",
				primaryEmotionConfidence: 0.9,
				riskFlag: false,
				sessionId,
				specificity: 5,
				thematicTags: s.tags,
				userLanguageTags: [],
			});
			if (s.followUp) {
				await ctx.db.insert("follow_up_cards", {
					cardText: "How's it sitting now?",
					createdAt: at,
					emotionalProfileId: profileId,
					escalationDerived: false,
					resolvedAt: now - s.followUp.answeredDaysAgo * DAY,
					sessionId,
					status: "resolved",
					tier: "standard",
					userResponse: s.followUp.response,
					workflowId: "seed-steadiness" as WorkflowId,
				});
			}
		}
		return SCENARIO.length;
	},
	returns: v.number(),
});
