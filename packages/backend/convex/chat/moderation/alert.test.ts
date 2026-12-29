// @vitest-environment edge-runtime
import { register as registerRateLimiter } from "@convex-dev/rate-limiter/test";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../../_generated/api";
import type { Id } from "../../_generated/dataModel";
import { allScheduledCalls, openChat } from "../../test/fixtures.helpers";
import { asAdmin, asNewUser } from "../../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	revenuecatMock,
} from "../../test/mocks.helpers";
import { messageById, releaseMessage } from "../core/delivery";
import { actOnLate } from "./late";
import { openReport } from "./reports";

interface Email {
	html: string;
	idempotencyKey?: string;
	subject: string;
	text: string;
	to: string;
}
const h = vi.hoisted(() => ({ emails: [] as Email[], fails: false }));

vi.mock("../../outreach/email/resend", async (orig) => ({
	...(await orig<typeof import("../../outreach/email/resend")>()),
	resendClient: () => ({
		sendEmail: (_ctx: unknown, email: Email) => {
			if (h.fails) {
				return Promise.reject(new Error("No email today"));
			}
			h.emails.push(email);
			return Promise.resolve("email");
		},
	}),
}));
vi.mock("./check", async (original) => ({
	...(await original<typeof import("./check")>()),
	startCheck: (
		ctx: Parameters<typeof releaseMessage>[0],
		{ itemId }: { itemId: Id<"chat_items"> }
	) => releaseMessage(ctx, itemId, Date.now()),
}));
vi.mock("../../lib/aggregates", () => aggregatesMock());
vi.mock("../../presence", () => ({ presentProfileIds: async () => new Set() }));
vi.mock("../../posthog", () => posthogMock());
vi.mock("../../revenuecat", () => revenuecatMock());

/** The email to staff about a report that can't wait (`docs/plan/chat-v1.md` §5.5). */

const NOW = Date.UTC(2026, 11, 28, 12);
const HOUR = 60 * 60_000;
const JOB = "chat/moderation/alert:send";

beforeEach(() => {
	h.emails.length = 0;
	h.fails = false;
	// Timers too, so that no scheduled email sends itself.
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("CHAT_V1_LIVE", "true");
	vi.stubEnv("XOLACER_CHAT_ENABLED", "true");
	vi.stubEnv("ESCALATION_ALERT_TO", "safety@example.com");
	vi.stubEnv("RESEND_API_KEY", "re_test_key");
	vi.stubEnv("EMAIL_TEST_MODE", "false");
	vi.stubEnv("ADMIN_APP_URL", "https://admin.example.com/");
	return () => {
		vi.unstubAllEnvs();
		vi.useRealTimers();
	};
});

type Chat = Awaited<ReturnType<typeof openChat>>;
type Root = Chat["root"];
type Reason = (typeof api.chat.reports.reportPerson)["_args"]["reason"];

async function opened() {
	const chat = await openChat();
	registerRateLimiter(chat.root);
	return chat;
}

const alerted = async (root: Root) =>
	(await allScheduledCalls(root))
		.filter(({ name }) => name === JOB)
		.map(({ args }) => args as { reportId: Id<"moderation_reports"> });
async function sendAll(root: Root) {
	for (const args of await alerted(root)) {
		await root.action(internal.chat.moderation.alert.send, args);
	}
}

let keys = 0;
const reportsThem = (
	{ conversationId }: Chat,
	who: Chat["seeker"],
	reason: Reason = "harassment"
) => {
	keys += 1;
	return who.t.action(api.chat.reports.reportPerson, {
		alsoBlock: false,
		clientId: `key-${keys}`,
		conversationId,
		reason,
	});
};
async function said({ conversationId, root }: Chat, who: Chat["seeker"]) {
	keys += 1;
	const { itemId } = await who.t.mutation(api.chat.messages.send, {
		clientId: `key-${keys}`,
		conversationId,
		text: "Very cruel words",
	});
	return { itemId, root };
}
/** What the check hears of a message that is out. */
const heard = (
	{ itemId, root }: { itemId: Id<"chat_items">; root: Root },
	found: Parameters<typeof actOnLate>[2]
) =>
	root.run(async (ctx) => {
		const item = await messageById(ctx, itemId);
		if (!item) {
			throw new Error("No message");
		}
		await actOnLate(ctx, { item, key: { itemId } } as never, found);
	});

describe("the alert about a chat report", () => {
	it("goes out for a report of a Xolacer, with a link and no word of who or what", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		await said(chat, xolacer);
		await reportsThem(chat, seeker);
		await sendAll(root);
		const [{ reportId } = { reportId: "" }] = await alerted(root);
		expect(h.emails).toHaveLength(1);
		const [email] = h.emails;
		expect(email).toMatchObject({
			idempotencyKey: `chat_report:${reportId}`,
			subject: "Chat report: about a Xolacer, harassment or bullying",
			to: "safety@example.com",
		});
		for (const body of [email?.text, email?.html]) {
			expect(body).toContain(
				`https://admin.example.com/chat-reports/${reportId}`
			);
			expect(body).toContain("report about a Xolacer");
			expect(body).toContain("Harassment or bullying");
			expect(body).toContain("Someone in the chat");
			expect(body).toContain("2026-12-28 12:00 UTC");
			expect(body).toContain("24 hours");
			for (const secret of [
				"River",
				"Camper",
				"cruel",
				seeker.profileId,
				xolacer.profileId,
				chat.conversationId,
			]) {
				expect(body).not.toContain(secret);
			}
		}
	});

	it("goes out for a severe result of the check, once however often it is heard", async () => {
		const chat = await opened();
		const { root, seeker } = chat;
		const message = await said(chat, seeker);
		await heard(message, { reason: "threat" });
		await heard(message, { reason: "threat" });
		await sendAll(root);
		expect(h.emails.map(({ subject }) => subject)).toEqual([
			"Chat report: severe, threat",
		]);
		expect(h.emails[0]?.text).toContain(
			"The safety check removed a message and made a severe report."
		);
	});

	it("goes out when a report that could wait turns severe, but not twice for a Xolacer's", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		const theirs = await said(chat, seeker);
		await heard(theirs, { doubt: "threat" });
		expect(await alerted(root)).toHaveLength(0);
		await heard(theirs, { reason: "threat" });
		expect(await alerted(root)).toHaveLength(1);

		const xolacers = await said(chat, xolacer);
		await heard(xolacers, { doubt: "threat" });
		expect(await alerted(root)).toHaveLength(2);
		await heard(xolacers, { reason: "threat" });
		expect(await alerted(root)).toHaveLength(2);
	});

	it("goes out when a Xolacer's turns severe, if the hour had no room for its first one", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		await reportsThem(chat, seeker);
		const theirs = await said(chat, xolacer);
		await heard(theirs, { doubt: "threat" });
		expect(await alerted(root)).toHaveLength(1);
		await heard(theirs, { reason: "threat" });
		await sendAll(root);
		expect(h.emails.map(({ subject }) => subject)).toEqual([
			"Chat report: about a Xolacer, harassment or bullying",
			"Chat report: severe, threat",
		]);
	});

	it("doesn't go out for the rest, or for a safety worry, which has its own", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		await reportsThem(chat, xolacer);
		await reportsThem(chat, seeker, "safety_concern");
		expect(await alerted(root)).toEqual([]);
		expect(
			(await allScheduledCalls(root)).filter(
				({ name }) => name === "escalation/alert:send"
			)
		).toHaveLength(1);
	});

	it("goes out once an hour about one person, for each kind", async () => {
		const chat = await opened();
		const { root, seeker, xolacer } = chat;
		await reportsThem(chat, seeker);
		await reportsThem(chat, seeker, "money");
		expect(await alerted(root)).toHaveLength(1);
		await heard(await said(chat, xolacer), { reason: "threat" });
		expect(await alerted(root)).toHaveLength(2);
		const other = await asNewUser(5, root);
		const about = (subjectProfileId: Id<"emotional_profiles">) =>
			root.run((ctx) =>
				openReport(
					ctx,
					{
						priority: "xolacer",
						reason: "harassment",
						source: "member",
						subjectProfileId,
					},
					null,
					Date.now()
				)
			);
		await about(other.profileId);
		expect(await alerted(root)).toHaveLength(3);
		// Whenever the hour began, and not by the clock's.
		for (const minutes of [10, 20, 30, 40, 50, 59]) {
			vi.setSystemTime(NOW + minutes * 60_000);
			await about(xolacer.profileId);
			expect(await alerted(root)).toHaveLength(3);
		}
		vi.setSystemTime(NOW + HOUR + 1);
		await about(xolacer.profileId);
		expect(await alerted(root)).toHaveLength(4);
	});

	it("isn't sent about one that staff closed first", async () => {
		const chat = await opened();
		const { root, seeker } = chat;
		await reportsThem(chat, seeker);
		const [args] = await alerted(root);
		await asAdmin(9, root).mutation(api.admin.chatReports.decide, {
			action: "dismiss",
			reportId: args?.reportId ?? "",
		});
		await sendAll(root);
		expect(h.emails).toEqual([]);
	});

	it("sends nothing with no inbox, and a report never fails with its email", async () => {
		vi.stubEnv("ESCALATION_ALERT_TO", "");
		const chat = await opened();
		const { root, seeker } = chat;
		await reportsThem(chat, seeker);
		expect(await alerted(root)).toEqual([]);

		vi.stubEnv("ESCALATION_ALERT_TO", "safety@example.com");
		h.fails = true;
		await reportsThem(chat, seeker, "money");
		await expect(sendAll(root)).rejects.toThrow("No email today");
		expect(
			await root.run((ctx) => ctx.db.query("moderation_reports").collect())
		).toHaveLength(2);
	});
});
