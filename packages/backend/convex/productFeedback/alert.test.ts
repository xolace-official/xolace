// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	noopJob,
	posthogMock,
	rateLimiterMock,
} from "../test/mocks.helpers";

interface Queued {
	from: string;
	html: string;
	idempotencyKey?: string;
	replyTo?: string[];
	subject: string;
	text: string;
	to: string;
}

const h = vi.hoisted(() => ({
	failure: undefined as Error | undefined,
	queued: [] as Queued[],
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../productFeedbackFlags", async (orig) => ({
	...(await orig<typeof import("../productFeedbackFlags")>()),
	flagSubjectOnStream: noopJob(),
}));
vi.mock("../outreach/email/resend", async (orig) => ({
	...(await orig<typeof import("../outreach/email/resend")>()),
	resendClient: () => ({
		sendEmail: (_ctx: unknown, email: Queued) => {
			if (h.failure) {
				return Promise.reject(h.failure);
			}
			h.queued.push(email);
			return Promise.resolve(`email_${h.queued.length}`);
		},
	}),
}));

const DEC_10 = Date.UTC(2026, 11, 10, 12, 30);
const INBOX = "feedback@xolaceinc.com";
const ADMIN_URL = "https://admin.xolaceinc.com";
const WORDS = "the piece about my sister never finished";
const CONTEXT = {
	appVersion: "1.18.0",
	buildNumber: "412",
	channel: "production",
	platform: "android",
	route: "/pieces/new",
	themeName: "quiet",
	updateId: "0b1c2d3e-ota",
};
const ALERT_JOB = "productFeedback/alert:send";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(DEC_10);
	h.queued.length = 0;
	h.failure = undefined;
	vi.stubEnv("RESEND_API_KEY", "re_test_key");
	vi.stubEnv("EMAIL_TEST_MODE", "false");
	vi.stubEnv("FEEDBACK_ALERT_TO", INBOX);
	vi.stubEnv("ADMIN_APP_URL", `${ADMIN_URL}/`);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

async function runAlerts(root: SeededUser["root"]): Promise<void> {
	const jobs = await root.run(async (ctx) => {
		const pending = (
			await ctx.db.system.query("_scheduled_functions").collect()
		).filter(
			(j) =>
				j.state.kind === "pending" &&
				j.name.replace(".js:", ":").endsWith(ALERT_JOB)
		);
		for (const j of pending) {
			await ctx.scheduler.cancel(j._id);
		}
		return pending;
	});
	for (const j of jobs) {
		await root.action(
			internal.productFeedback.alert.send,
			j.args[0] as { feedbackId: Id<"product_feedback"> }
		);
	}
}

async function send(
	user: SeededUser,
	kind: "bug" | "idea" | "concern",
	extra: { subjectProfileId?: Id<"emotional_profiles"> } = {}
) {
	await user.t.mutation(api.productFeedback.submit, {
		context: CONTEXT,
		kind,
		mayContact: true,
		text: WORDS,
		...extra,
	});
}

describe("productFeedback/alert", () => {
	it.each([
		["bug", "Problem"],
		["idea", "Idea"],
		["concern", "Concern"],
	] as const)(
		"a %s queues one alert whose subject starts %s",
		async (kind, label) => {
			const maker = await asNewUser();
			await send(maker, kind);
			await runAlerts(maker.root);

			expect(h.queued).toHaveLength(1);
			expect(h.queued[0]?.to).toBe(INBOX);
			expect(h.queued[0]?.subject.startsWith(label)).toBe(true);
		}
	);

	it("never carries the user's words", async () => {
		const maker = await asNewUser();
		const subject = await asNewUser(2, maker.root);
		await send(maker, "concern", { subjectProfileId: subject.profileId });
		await runAlerts(maker.root);

		const [email] = h.queued;
		const whole = JSON.stringify(email);
		expect(whole).not.toContain(WORDS);
		expect(whole).not.toContain("sister");
	});

	it("queues nothing for an inbox off staging's allowlist", async () => {
		vi.stubEnv("EMAIL_ALLOWLIST", "staff@xolaceinc.com");
		const maker = await asNewUser();
		await send(maker, "bug");
		await runAlerts(maker.root);

		expect(h.queued).toHaveLength(0);
	});

	it("keeps the feedback when the send fails", async () => {
		h.failure = new Error("resend is down");
		const maker = await asNewUser();
		await send(maker, "bug");
		await expect(runAlerts(maker.root)).rejects.toThrow("resend is down");

		const rows = await maker.root.run((ctx) =>
			ctx.db.query("product_feedback").collect()
		);
		expect(rows).toHaveLength(1);
	});
});
