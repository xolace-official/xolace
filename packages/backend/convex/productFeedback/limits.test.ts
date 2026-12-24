// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api } from "../_generated/api";
import { ERROR_CODES } from "../lib/shared";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, posthogMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const CONTEXT = {
	appVersion: "1.18.0",
	platform: "ios",
	route: "/settings",
	themeName: "quiet",
};

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 11, 10, 12));
});

afterEach(() => {
	vi.useRealTimers();
});

async function aMaker() {
	const maker = await asNewUser();
	maker.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	return maker;
}

const submit = (maker: SeededUser, kind: "bug" | "idea" | "concern") =>
	maker.t.mutation(api.productFeedback.submit, {
		context: CONTEXT,
		kind,
		text: "something",
	});

const rows = (maker: SeededUser) =>
	maker.root.run((ctx) => ctx.db.query("product_feedback").collect());

describe("productFeedback.submit rate limits", () => {
	it("keeps an old build's Settings notes on their own 5 a day (#1068)", async () => {
		const maker = await aMaker();
		const oldSettingsNote = () =>
			maker.t.mutation(api.feedback.submit, {
				text: "something",
				type: "general",
			});
		for (let i = 0; i < 5; i++) {
			await oldSettingsNote();
		}

		await expect(oldSettingsNote()).rejects.toMatchObject({
			data: { code: ERROR_CODES.rateLimited },
		});
		await submit(maker, "idea");
		expect(await rows(maker)).toHaveLength(6);
	});
});
