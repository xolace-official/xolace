// @vitest-environment edge-runtime
/**
 * The escalation alert (#992): one email to the staff inbox per new
 * escalation event, holding a link to it in admin and never the evidence,
 * the person or their words. Events are written through
 * `escalation.events.create`; the scheduled alert is then run by hand, with
 * the Resend component stubbed at `outreach/email/resend`. What can go
 * wrong: a deduped repeat emails again; the evidence or a profile id lands
 * in the email; a deployment with no inbox schedules anything; test mode or
 * the allowlist is ignored; a send failure fails the event.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

interface Queued {
	from: string;
	html: string;
	idempotencyKey?: string;
	subject: string;
	text: string;
	to: string;
}

const h = vi.hoisted(() => ({ queued: [] as Queued[] }));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../outreach/email/resend", async (orig) => ({
	...(await orig<typeof import("../outreach/email/resend")>()),
	resendClient: () => ({
		sendEmail: (_ctx: unknown, email: Queued) => {
			h.queued.push(email);
			return Promise.resolve(`email_${h.queued.length}`);
		},
	}),
}));

const DEC_10 = Date.UTC(2026, 11, 10, 12, 30);
const INBOX = "safety@xolaceinc.com";
const ADMIN_URL = "https://admin.xolaceinc.com";
const EVIDENCE = "Moderation: self-harm/intent (0.91). Classification: 9/10";
const ALERT_JOB = "escalation/alert:send";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(DEC_10);
	h.queued.length = 0;
	vi.stubEnv("RESEND_API_KEY", "re_test_key");
	vi.stubEnv("EMAIL_TEST_MODE", "false");
	vi.stubEnv("ESCALATION_ALERT_TO", INBOX);
	vi.stubEnv("ADMIN_APP_URL", `${ADMIN_URL}/`);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** The alert jobs waiting, cancelled so only `runAlerts` runs them. */
async function pendingAlerts(root: SeededUser["root"]) {
	return await root.run(async (ctx) => {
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
}

async function runAlerts(root: SeededUser["root"]): Promise<number> {
	const jobs = await pendingAlerts(root);
	for (const j of jobs) {
		await root.action(
			internal.escalation.alert.send,
			j.args[0] as { eventId: Id<"escalation_events"> }
		);
	}
	return jobs.length;
}

async function raiseSession(user: SeededUser, sessionId?: Id<"sessions">) {
	return await user.root.mutation(internal.escalation.events.create, {
		actionTaken: "crisis_line_presented",
		emotionalProfileId: user.profileId,
		resourcesPresented: [],
		sessionId: sessionId ?? (await seedSession(user.root, user.profileId)),
		triggerConfidence: 0.91,
		triggerEvidence: EVIDENCE,
		triggerType: "explicit_crisis_language",
	});
}

describe("escalation/alert", () => {
	it("emails the inbox once, with a link to the event and none of its evidence", async () => {
		const user = await asNewUser();
		const eventId = await raiseSession(user);

		expect(await runAlerts(user.root)).toBe(1);
		expect(h.queued).toHaveLength(1);
		const [email] = h.queued;
		expect(email?.to).toBe(INBOX);
		expect(email?.idempotencyKey).toBe(`escalation_event:${eventId}`);
		expect(email?.subject).toBe(
			"Escalation: Session, explicit crisis language"
		);
		const link = `${ADMIN_URL}/escalations/${eventId}`;
		for (const body of [email?.text, email?.html]) {
			expect(body).toContain(link);
			expect(body).toContain("0.91");
			expect(body).toContain("Crisis line shown");
			expect(body).toContain("2026-12-10 12:30 UTC");
			expect(body).not.toContain("self-harm");
			expect(body).not.toContain(user.profileId);
		}
	});

	it("names the source for a channel event", async () => {
		const user = await asNewUser();
		await user.root.mutation(internal.escalation.events.create, {
			actionTaken: "resources_shown",
			emotionalProfileId: user.profileId,
			resourcesPresented: [],
			source: "telegram",
			triggerConfidence: 0.7,
			triggerEvidence: EVIDENCE,
			triggerType: "crisis_keywords",
		});
		await runAlerts(user.root);
		expect(h.queued[0]?.subject).toBe("Escalation: Telegram, crisis keywords");
	});

	it("sends nothing for a repeat the dedupe folds into the first event", async () => {
		const user = await asNewUser();
		const sessionId = await seedSession(user.root, user.profileId);
		const first = await raiseSession(user, sessionId);
		const again = await raiseSession(user, sessionId);

		expect(again).toBe(first);
		expect(await runAlerts(user.root)).toBe(1);
	});

	it("schedules nothing on a deployment with no inbox", async () => {
		vi.stubEnv("ESCALATION_ALERT_TO", "");
		const user = await asNewUser();
		await raiseSession(user);
		expect(await runAlerts(user.root)).toBe(0);
	});

	it("goes to Resend's test address in test mode", async () => {
		vi.stubEnv("EMAIL_TEST_MODE", "true");
		const user = await asNewUser();
		await raiseSession(user);
		await runAlerts(user.root);
		expect(h.queued[0]?.to).toBe("delivered@resend.dev");
	});

	it("sends nothing to an inbox off the staging allowlist", async () => {
		vi.stubEnv("EMAIL_ALLOWLIST", "someone-else@xolaceinc.com");
		const user = await asNewUser();
		await raiseSession(user);
		await runAlerts(user.root);
		expect(h.queued).toHaveLength(0);
	});

	it("names the page instead of linking when admin's URL is unset", async () => {
		vi.stubEnv("ADMIN_APP_URL", "");
		const user = await asNewUser();
		await raiseSession(user);
		await runAlerts(user.root);
		expect(h.queued[0]?.text).toContain(
			"Review it in admin, under Escalations."
		);
	});
});
