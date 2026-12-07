// @vitest-environment edge-runtime
/**
 * #774: usage analytics for outreach channels, sent to PostHog from the
 * server. Driven through the real link, revoke, routing, delivery, answer and
 * inbound paths, with PostHog replaced by a recorder. What can go wrong: an
 * event carries a key outside its allowlist (text, a Telegram id, an
 * outreach id, a raw error); a crisis text reaches PostHog; an answer names
 * the wrong surface or nudge channel; a routing outcome is sent twice or not
 * at all.
 */
import type { WorkflowId } from "@convex-dev/workflow";
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	vi,
	it as vitestIt,
} from "vitest";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	EMPTY_CATEGORIES,
	type ModerationResult,
} from "../ai/providers/moderation";
import { cancelWelcome, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { OUTREACH_EVENT_KEYS } from "./analytics";
import { ANSWER_BUTTONS } from "./telegram/copy";
import {
	backend,
	configure,
	forgetCalls,
	linkChat,
	messageUpdate,
	post,
	processSoon,
	STRANGER_CHAT,
	sent,
	setTelegram,
	stubTelegramEachTest,
} from "./telegram/telegram.helpers";

type Captured = {
	distinctId?: string;
	event: string;
	properties?: Record<string, unknown>;
};

/** What the mocks record and return. */
const h = vi.hoisted(() => ({
	captured: [] as Captured[],
	moderation: null as unknown,
	/** The reply writer fails. */
	replyDown: false,
}));

vi.mock("../posthog", () => ({
	posthog: {
		capture: async (_ctx: unknown, args: Captured) => {
			h.captured.push(args);
		},
	},
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(() => false));
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: async () => undefined,
}));
vi.mock("@convex-dev/workflow", async (orig) => {
	const real = await orig<typeof import("@convex-dev/workflow")>();
	let n = 0;
	class WorkflowManager extends real.WorkflowManager {
		start = async () => `wf_started_${++n}` as never;
		cancel = async () => {};
	}
	return { ...real, WorkflowManager };
});
vi.mock("../ai/providers/moderation", async (orig) => ({
	...(await orig<typeof import("../ai/providers/moderation")>()),
	moderateInput: async () => h.moderation,
}));
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	getAnthropicClient: () => ({
		messages: {
			create: async (body: { system: string }) => {
				if (!body.system.includes("private Telegram chat") || h.replyDown) {
					throw new Error("model down");
				}
				return {
					content: [{ text: "I'm here.\nHow are you now?", type: "text" }],
					usage: { input_tokens: 0, output_tokens: 0 },
				};
			},
		},
	}),
}));

const CLEAN: ModerationResult = {
	categories: EMPTY_CATEGORIES,
	categoryScores: {},
	flagged: false,
};
const CARD_TEXT = "Work has been a lot since Tuesday's review.";
const USER_TEXT = "Long day, but I walked it off.";
const CRISIS_TEXT = "I want to end my life";

stubTelegramEachTest();
beforeEach(() => {
	h.captured.length = 0;
	h.moderation = CLEAN;
	h.replyDown = false;
});

afterEach(() => {
	vi.restoreAllMocks();
});

const isOutreachEvent = (
	event: string
): event is keyof typeof OUTREACH_EVENT_KEYS =>
	Object.hasOwn(OUTREACH_EVENT_KEYS, event);

/**
 * Every event the test produced: a known event, only allowlisted keys, and
 * nothing that names the chat, an id or what anyone wrote.
 */
function expectOnlyAllowed() {
	for (const { event, properties } of h.captured) {
		if (!isOutreachEvent(event)) {
			throw new Error(`not an outreach event: ${event}`);
		}
		const allowed: readonly string[] = OUTREACH_EVENT_KEYS[event];
		for (const key of Object.keys(properties ?? {})) {
			expect(allowed, `${event}.${key}`).toContain(key);
		}
		const sentText = JSON.stringify(properties);
		for (const forbidden of [
			String(STRANGER_CHAT),
			"sam_t",
			CARD_TEXT,
			USER_TEXT,
			CRISIS_TEXT,
		]) {
			expect(sentText).not.toContain(forbidden);
		}
	}
}

/** `it`, then the allowlist check over everything it captured. */
const it = (name: string, body: () => Promise<void>) =>
	vitestIt(name, async () => {
		await body();
		expectOnlyAllowed();
	});

const named = (event: string) =>
	h.captured.filter((c) => c.event === event).map((c) => c.properties);

async function linkable() {
	const user = await asNewUser();
	// These tests move the clock days on; the sign-up's welcome isn't theirs.
	await cancelWelcome(user.root);
	backend(user.root);
	const secret = await configure(user.root);
	await setTelegram(user, { enabled: true, plan: "free" });
	forgetCalls();
	h.captured.length = 0;
	return { secret, user };
}

/** A linked chat (Telegram first), push on too, nothing captured yet. */
async function linked() {
	const { secret, user } = await linkable();
	await linkChat(user, secret);
	await setNotifications(user, { enabled: true });
	forgetCalls();
	h.captured.length = 0;
	return { secret, user };
}

const setNotifications = (
	user: SeededUser,
	notifications: Partial<Doc<"preferences">["notifications"]>
) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				notifications: { ...prefs.notifications, ...notifications },
			});
		}
	});

let nextWorkflow = 0;
async function seedCard(user: SeededUser) {
	nextWorkflow += 1;
	const workflowId = `wf_analytics_${nextWorkflow}` as WorkflowId;
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "completed",
	});
	const cardId = await user.root.run((ctx) =>
		ctx.db.insert("follow_up_cards", {
			cardText: CARD_TEXT,
			createdAt: Date.now(),
			emotionalProfileId: user.profileId,
			escalationDerived: false,
			sessionId,
			status: "pending",
			tier: "standard",
			workflowId,
		})
	);
	return { cardId, workflowId };
}

async function nudge(user: SeededUser, workflowId: WorkflowId) {
	await user.root.mutation(internal.followUps.sendFollowUpNudge, {
		workflowId,
	});
	await processSoon(user.root);
}

type Keyboard = { callback_data?: string; text: string }[][];
let nextUpdate = 70_000;
function tapUpdate(data: string) {
	nextUpdate += 1;
	return {
		callback_query: {
			chat_instance: "1",
			data,
			from: { first_name: "Sam", id: STRANGER_CHAT, is_bot: false },
			id: `cb_${nextUpdate}`,
			message: {
				chat: { id: STRANGER_CHAT, type: "private" },
				date: 0,
				message_id: 101,
			},
		},
		update_id: nextUpdate,
	};
}

/** The sent check-in's button for an answer, as Telegram sends it back. */
function answerData(text: string): string {
	const markup = sent("sendMessage")[0]?.params.reply_markup as
		| { inline_keyboard: Keyboard }
		| undefined;
	const data = markup?.inline_keyboard
		.flat()
		.find((b) => b.text === text)?.callback_data;
	if (!data) {
		throw new Error(`no ${text} button`);
	}
	return data;
}

async function tap(user: SeededUser, secret: string, data: string) {
	await post(user.root, tapUpdate(data), secret);
	await processSoon(user.root);
}

async function write(user: SeededUser, secret: string, text: string) {
	await post(user.root, messageUpdate(STRANGER_CHAT, text), secret);
	await processSoon(user.root);
}

describe("telegram_inbound", () => {
	it("a tap and a text that get AI replies", async () => {
		const { secret, user } = await linked();
		const { workflowId } = await seedCard(user);
		await nudge(user, workflowId);
		await tap(user, secret, answerData(ANSWER_BUTTONS.still_here));
		await write(user, secret, USER_TEXT);

		expect(named("telegram_inbound")).toEqual([
			{ kind: "tap", outcome: "ai_reply", plan: "free" },
			{ kind: "text", outcome: "ai_reply", plan: "free" },
		]);
	});

	it("a stranger's text is stranger, under no person", async () => {
		const { secret, user } = await linkable();
		await write(user, secret, "hello?");
		expect(h.captured).toEqual([
			{
				distinctId: "telegram_stranger",
				event: "telegram_inbound",
				properties: {
					$process_person_profile: false,
					kind: "text",
					outcome: "stranger",
				},
			},
		]);
	});

	it("a crisis text sends nothing to PostHog", async () => {
		const { secret, user } = await linked();
		await write(user, secret, CRISIS_TEXT);

		expect(sent("sendMessage").length).toBeGreaterThan(0);
		expect(h.captured).toEqual([]);
	});
});
