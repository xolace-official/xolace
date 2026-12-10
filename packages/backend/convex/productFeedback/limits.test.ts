// @vitest-environment edge-runtime
/**
 * Submit's rate limits stay as they were when #1066 added the alert and the
 * consent: 10 problems or ideas a day, and a concern on its own budget of 2,
 * so feedback never uses up the way to report someone. Runs against the
 * real limiter component. Failure modes: a limit is lost or loosened; the
 * budgets merge; a refused submit still saves a row.
 */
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

/** A user on a backend with the rate limiter mounted. */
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
	it("takes 10 problems and ideas a day, then refuses without saving", async () => {
		const maker = await aMaker();
		for (let i = 0; i < 10; i++) {
			await submit(maker, i % 2 === 0 ? "bug" : "idea");
		}

		await expect(submit(maker, "idea")).rejects.toMatchObject({
			data: { code: ERROR_CODES.rateLimited, kind: "idea" },
		});
		expect(await rows(maker)).toHaveLength(10);
	});

	it("keeps 2 concerns a day apart from that budget", async () => {
		const maker = await aMaker();
		for (let i = 0; i < 10; i++) {
			await submit(maker, "bug");
		}

		await submit(maker, "concern");
		await submit(maker, "concern");
		await expect(submit(maker, "concern")).rejects.toMatchObject({
			data: { code: ERROR_CODES.rateLimited, kind: "concern" },
		});
		expect(await rows(maker)).toHaveLength(12);
	});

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
