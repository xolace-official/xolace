import type { PostHog } from "posthog-react-native";
import { beforeEach, describe, expect, it, vi } from "vitest";

describe("intake events (#704)", () => {
	let analytics: typeof import("@/features/intake/analytics");
	let capture: ReturnType<typeof vi.fn>;
	let posthog: PostHog;

	beforeEach(async () => {
		vi.resetModules();
		analytics = await import("@/features/intake/analytics");
		capture = vi.fn();
		posthog = { capture } as unknown as PostHog;
	});

	const captured = (event: string) =>
		capture.mock.calls
			.filter(([name]) => name === event)
			.map(([, props]) => props);

	it("sends how the answer came in and its length, never the words", () => {
		analytics.trackIntakeStarted(posthog, 0);
		analytics.trackAnswerGiven(posthog, "typed", "I'm not sleeping");
		expect(captured("intake_answer_given")).toEqual([
			{ answer_length: 16, answer_mode: "typed", intake_arm: "v2" },
		]);
	});
});
