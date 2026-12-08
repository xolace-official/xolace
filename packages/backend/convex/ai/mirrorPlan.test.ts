import { describe, expect, it } from "vitest";
import { decideMirrorOutcome, resolveMirrorTone } from "./mirrorPlan";
import type { ClassificationResult } from "./providers/anthropic";
import type { SafeguardResult } from "./safeguard";

const classification = (
	overrides: Partial<ClassificationResult> = {}
): ClassificationResult => ({
	intensity: 5,
	primaryEmotion: "sadness",
	primaryEmotionConfidence: 0.8,
	requiresFollowUp: false,
	specificity: 7,
	supportNeed: "none",
	thematicTags: [],
	userLanguageTags: [],
	...overrides,
});

const safeguard = (
	overrides: Partial<SafeguardResult> = {}
): SafeguardResult => ({
	actionTaken: "resources_shown",
	isCrisis: false,
	isEscalation: false,
	level: "none",
	resourcesPresented: [],
	riskFlag: false,
	shouldReject: false,
	triggerConfidence: 0,
	triggerEvidence: "",
	...overrides,
});

const decide = (input?: Partial<Parameters<typeof decideMirrorOutcome>[0]>) =>
	decideMirrorOutcome({
		classification: classification(),
		entryType: "open_prompt",
		isPremium: false,
		profileReachedToday: false,
		rawMirrorTone: undefined,
		safeguard: safeguard(),
		...input,
	});

describe("resolveMirrorTone", () => {
	it("downgrades witnessed when not premium", () => {
		expect(resolveMirrorTone("witnessed", false)).toBe("adaptive");
	});

	it("keeps witnessed for premium", () => {
		expect(resolveMirrorTone("witnessed", true)).toBe("witnessed");
	});
});

describe("decideMirrorOutcome", () => {
	it("passes the gate's guards through — escalation and the same-day reach", () => {
		const faint = classification({ specificity: 2 });
		expect(
			decide({
				classification: faint,
				safeguard: safeguard({
					isEscalation: true,
					level: "crisis",
					triggerType: "explicit_crisis_language",
				}),
			}).claimStrength
		).toBe("measured");
		expect(
			decide({ classification: faint, profileReachedToday: true }).claimStrength
		).toBe("measured");
		expect(
			decide({ classification: faint, episodicTopScore: 0.9 }).claimStrength
		).toBe("measured");
	});

	it("mirrors the safeguard consequence flags", () => {
		const plan = decide({
			safeguard: safeguard({
				isCrisis: true,
				isEscalation: true,
				level: "crisis",
				riskFlag: true,
				triggerType: "explicit_crisis_language",
			}),
		});
		expect(plan.isEscalation).toBe(true);
		expect(plan.riskFlag).toBe(true);
		expect(plan.isCrisis).toBe(true);
	});

	it("requires follow-up on escalation even when the classifier says no", () => {
		expect(
			decide({ safeguard: safeguard({ isEscalation: true }) }).requiresFollowUp
		).toBe(true);
	});

	it("requires follow-up when the classifier asks for it", () => {
		expect(
			decide({ classification: classification({ requiresFollowUp: true }) })
				.requiresFollowUp
		).toBe(true);
	});

	it("gives a session the safeguard flagged Three breaths, never what it would have had", () => {
		const angry = classification({ intensity: 6, primaryEmotion: "anger" });
		expect(decide({ classification: angry }).exerciseTitle).toBe(
			"pause_before_acting"
		);
		for (const flag of [
			{ riskFlag: true },
			{ isEscalation: true },
			{ isCrisis: true },
			{ level: "elevated" as const },
			{ level: "crisis" as const },
		]) {
			expect(
				decide({ classification: angry, safeguard: safeguard(flag) })
					.exerciseTitle
			).toBe("reset");
		}
	});
});
