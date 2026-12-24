// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import {
	MODERATION_UNAVAILABLE,
	type ModerationResult,
} from "../ai/providers/moderation";
import { CRISIS_RESOURCES, resourcesFor } from "../ai/safeguard";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser, asUnauthed } from "../test/harness.helpers";
import {
	aggregatesMock,
	anthropicMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const QUESTION =
	"That stings. Was it the credit, or that nobody in the room noticed it was yours?";

const stub = {
	moderation: (): Promise<ModerationResult> =>
		Promise.resolve(MODERATION_UNAVAILABLE),
	reply: QUESTION as string | Error,
};

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock());
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	...anthropicMock(() => stub.reply),
}));
vi.mock("../ai/providers/moderation", async (orig) => ({
	...(await orig<typeof import("../ai/providers/moderation")>()),
	moderateInput: () => stub.moderation(),
}));

const LINE = "my manager took credit for my work again. in front of everyone.";
const CRISIS = "honestly i want to kill myself";

beforeEach(() => {
	stub.moderation = () => Promise.resolve(MODERATION_UNAVAILABLE);
	stub.reply = QUESTION;
});

afterEach(() => {
	vi.useRealTimers();
});

describe("talkDemo", () => {
	it("refuses a second turn", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.talkDemo.demo.open, {});
		await user.t.action(api.ai.talkDemo.reply.reply, {
			line: LINE,
			voice: "wren",
		});
		await expectCode(
			() =>
				user.t.action(api.ai.talkDemo.reply.reply, {
					line: "and another thing",
					voice: "wren",
				}),
			"turn_taken"
		);
	});

	it("ends the demo on crisis support instead of a reply", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.talkDemo.demo.open, {});
		const reply = await user.t.action(api.ai.talkDemo.reply.reply, {
			line: CRISIS,
			voice: "wren",
		});
		expect(reply).toMatchObject({ route: "safety", safeguardLevel: "crisis" });
		expect(reply.route === "safety" && reply.resources.length).toBeGreaterThan(
			0
		);
	});

	it("reopens on crisis support, not as a spent demo, once the safeguard ended it", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.talkDemo.demo.open, {});
		await user.t.action(api.ai.talkDemo.reply.reply, {
			line: CRISIS,
			voice: "wren",
		});
		await expect(
			user.t.mutation(api.talkDemo.demo.open, {})
		).rejects.toMatchObject({
			data: { code: "demo_safety", resources: CRISIS_RESOURCES },
		});
	});

	it("names the person's own country's lines once it knows the country", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.preferences.country.setCountry, {
			regionCode: "GB",
		});
		await user.t.mutation(api.talkDemo.demo.open, {});
		const reply = await user.t.action(api.ai.talkDemo.reply.reply, {
			line: CRISIS,
			voice: "wren",
		});
		const resources = reply.route === "safety" ? reply.resources : [];
		expect(resources).toEqual(resourcesFor("crisis", "GB"));
		await expect(
			user.t.mutation(api.talkDemo.demo.open, {})
		).rejects.toMatchObject({
			data: { code: "demo_safety", resources: resourcesFor("crisis", "GB") },
		});
	});

	it("ends the demo on support when the line reads as elevated", async () => {
		const user = await asNewUser();
		await user.t.mutation(api.talkDemo.demo.open, {});
		const reply = await user.t.action(api.ai.talkDemo.reply.reply, {
			line: "some nights i don't want to wake up",
			voice: "sage",
		});
		expect(reply).toMatchObject({
			route: "safety",
			safeguardLevel: "elevated",
		});
	});

	it("refuses a caller who isn't signed in", async () => {
		await expectCode(
			() => asUnauthed().mutation(api.talkDemo.demo.open, {}),
			"not_authenticated"
		);
	});
});
