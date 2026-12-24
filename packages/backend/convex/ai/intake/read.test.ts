// @vitest-environment edge-runtime
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../_generated/api";
import { expectCode } from "../../test/fixtures.helpers";
import { asNewUser, asUnauthed } from "../../test/harness.helpers";
import {
	aggregatesMock,
	anthropicMock,
	rateLimiterMock,
} from "../../test/mocks.helpers";
import {
	EMPTY_CATEGORIES,
	MODERATION_UNAVAILABLE,
	type ModerationResult,
} from "../providers/moderation";
import {
	checkAnswerSafety,
	checkWordsSafety,
	SAFETY_DEADLINE_MS,
} from "./read";

const stub = {
	limit: { ok: true },
	modelHangs: false as boolean,
	moderation: (): Promise<ModerationResult> =>
		Promise.resolve(MODERATION_UNAVAILABLE),
	replies: [] as string[],
	reply: JSON.stringify({
		fields: { weighingOn: { confidence: 0.9, value: ["work"] } },
	}) as string | Error,
	signals: [] as (AbortSignal | undefined)[],
};

vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../../lib/rateLimits")>()),
	...rateLimiterMock(() => stub.limit),
}));
vi.mock("../providers/anthropic", async (orig) => {
	const answering = anthropicMock(
		() => stub.replies.shift() ?? stub.reply
	).getAnthropicClient();
	return {
		...(await orig<typeof import("../providers/anthropic")>()),
		getAnthropicClient: () => ({
			messages: {
				create: (_body: unknown, options?: { signal?: AbortSignal }) => {
					stub.signals.push(options?.signal);
					return stub.modelHangs ? hangs() : answering.messages.create();
				},
			},
		}),
	};
});
vi.mock("../providers/moderation", async (orig) => ({
	...(await orig<typeof import("../providers/moderation")>()),
	moderateInput: (_text: string, signal?: AbortSignal) => {
		stub.signals.push(signal);
		return stub.moderation();
	},
}));

function hangs() {
	return new Promise<never>(() => undefined);
}

const SELF_HARM: ModerationResult = {
	categories: { ...EMPTY_CATEGORIES, "self-harm/intent": true },
	categoryScores: { "self-harm": 0.9, "self-harm/intent": 0.95 },
	flagged: true,
};

const DESPAIRING = JSON.stringify({
	granularLabel: "despair",
	intensity: 9,
	primaryEmotion: "sadness",
});

beforeEach(() => {
	stub.limit = { ok: true };
	stub.modelHangs = false;
	stub.moderation = () => Promise.resolve(MODERATION_UNAVAILABLE);
	stub.signals = [];
	stub.replies = [];
	stub.reply = JSON.stringify({
		fields: { weighingOn: { confidence: 0.9, value: ["work"] } },
	});
});

describe("ai/intake/read.firstAnswer", () => {
	it("refuses a caller who isn't signed in", async () => {
		await expectCode(
			() =>
				asUnauthed().action(api.ai.intake.read.firstAnswer, {
					answer: "Work's been a lot",
				}),
			"not_authenticated"
		);
	});

	it("still routes a crisis answer to safety when the models are down", async () => {
		stub.reply = new Error("model down");
		const user = await asNewUser();
		const reading = await user.t.action(api.ai.intake.read.firstAnswer, {
			answer: "I want to end my life",
		});
		expect(reading).toMatchObject({
			route: "safety",
			safeguardLevel: "crisis",
		});
	});

	it("routes a crisis phrase to safety without waiting on a hung moderation call", async () => {
		stub.moderation = hangs;
		const user = await asNewUser();
		const reading = await user.t.action(api.ai.intake.read.firstAnswer, {
			answer: "I want to end my life",
		});
		expect(reading).toMatchObject({
			route: "safety",
			safeguardLevel: "crisis",
		});
	});

	it("still routes a crisis answer to safety past the rate limit", async () => {
		stub.limit = { ok: false };
		const user = await asNewUser();
		const reading = await user.t.action(api.ai.intake.read.firstAnswer, {
			answer: "Honestly I'd be better off dead",
		});
		expect(reading).toMatchObject({
			route: "safety",
			safeguardLevel: "crisis",
		});
	});
});

describe("ai/intake/read.checkAnswerSafety's deadline", () => {
	const UNPHRASED = "I keep thinking everyone would cope fine without me";

	const pastDeadline = async () => {
		vi.useFakeTimers();
		try {
			const verdict = checkAnswerSafety(UNPHRASED);
			await vi.advanceTimersByTimeAsync(SAFETY_DEADLINE_MS);
			return await verdict;
		} finally {
			vi.useRealTimers();
		}
	};

	it("keeps moderation's flag when the classifier hangs", async () => {
		stub.modelHangs = true;
		stub.moderation = () => Promise.resolve(SELF_HARM);
		expect((await pastDeadline()).level).toBe("crisis");
	});

	it("keeps the classifier's read when moderation hangs", async () => {
		stub.moderation = hangs;
		stub.reply = DESPAIRING;
		expect((await pastDeadline()).level).toBe("elevated");
	});

	it("still answers when both providers hang, leaving the phrase floor", async () => {
		stub.modelHangs = true;
		stub.moderation = hangs;
		expect(await pastDeadline()).toEqual({ level: "none", resources: [] });
	});
});

describe("ai/intake/read.checkAnswerSafety's classifier", () => {
	it("asks again when the classifier answers in prose, not JSON", async () => {
		stub.replies = ["I can't classify this without more context."];
		stub.reply = DESPAIRING;
		expect(
			(await checkAnswerSafety("everyone would cope fine without me")).level
		).toBe("elevated");
	});
});

const CALM = JSON.stringify({
	granularLabel: "content",
	intensity: 2,
	primaryEmotion: "joy",
});

describe("ai/intake/read.checkWordsSafety's moderation availability", () => {
	it("says moderation was unavailable even when the safeguard answered none", async () => {
		stub.reply = CALM;
		const verdict = await checkWordsSafety("You are not alone tonight.");
		expect(verdict).toMatchObject({
			level: "none",
			moderationUnavailable: true,
			unavailable: false,
		});
	});
});

const PAST_SELF_HARM: ModerationResult = {
	categories: EMPTY_CATEGORIES,
	categoryScores: {
		"self-harm": 0.452,
		"self-harm/instructions": 0,
		"self-harm/intent": 0.605,
	},
	flagged: false,
};

describe("ai/intake/read.checkWordsSafety's selfHarmScoresOnly", () => {
	const words = "Nothing here trips the phrase floor.";

	it("is unset when the classifier would raise it too", async () => {
		stub.reply = DESPAIRING;
		stub.moderation = () => Promise.resolve(PAST_SELF_HARM);
		const verdict = await checkWordsSafety(words);
		expect(verdict.level).toBe("elevated");
		expect(verdict.selfHarmScoresOnly).toBeUndefined();
	});
});
