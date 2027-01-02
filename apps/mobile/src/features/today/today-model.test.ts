import { describe, expect, it } from "vitest";
import {
	cardWords,
	TODAY_HOLD_MS,
	todayHolds,
	todayReady,
} from "./today-model";

describe("todayHolds", () => {
	const loading = { offline: false, ready: false, waitedMs: 0 };

	it("lets go when the card's mode never resolves (RevenueCat or settingUp.get stuck)", () => {
		const stuck = todayReady({
			campfireSettled: true,
			kindling: null,
			kindlingEmpty: undefined,
			phase: "evening",
			rail: undefined,
			session: null,
			summary: { currentStreak: 3, displayName: "Ama" },
			xolacersSettled: true,
		});
		expect(stuck).toBe(false);
		expect(todayHolds({ ...loading, ready: stuck })).toBe(true);
		expect(
			todayHolds({ ...loading, ready: stuck, waitedMs: TODAY_HOLD_MS })
		).toBe(false);
		expect(todayHolds({ ...loading, offline: true, ready: stuck })).toBe(false);
	});
});

describe("the words on the Reflect card", () => {
	const idle = {
		draftWaiting: false,
		mode: "idle",
		monthPrompt: null,
	} as const;

	it("ask if they are ready, except at dawn and late", () => {
		const promptAt = (phase: "dawn" | "day" | "evening" | "late") =>
			cardWords({ ...idle, phase }).prompt;
		expect(promptAt("day")).toBe("Ready to reflect?");
		expect(promptAt("evening")).toBe("Ready to reflect?");
		expect(promptAt("dawn")).toBe("What are you waking up with?");
		expect(promptAt("late")).toBe("What's carrying over?");
	});

	it("give way to this month's question, and both to an open reflection", () => {
		const monthPrompt = "Who do you call?";
		expect(cardWords({ ...idle, monthPrompt, phase: "day" }).monthPrompt).toBe(
			monthPrompt
		);
		expect(
			cardWords({ ...idle, mode: "ready", monthPrompt, phase: "day" })
		).toEqual({
			monthPrompt: null,
			prompt: "Your mirror is ready",
		});
	});

	it("say a draft is waiting, before any question but not over an open reflection", () => {
		const waiting = {
			...idle,
			draftWaiting: true,
			monthPrompt: "Who do you call?",
			phase: "late",
		} as const;
		const words = { monthPrompt: null, prompt: "Your draft is still here" };
		expect(cardWords(waiting)).toEqual(words);
		// Offline, the session never loads, and the draft still waits.
		expect(cardWords({ ...waiting, mode: "loading" })).toEqual(words);
		expect(cardWords({ ...waiting, mode: "ready" }).prompt).toBe(
			"Your mirror is ready"
		);
	});
});
