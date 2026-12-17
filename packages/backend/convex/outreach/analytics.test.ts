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
import {
	afterEach,
	beforeEach,
	describe,
	expect,
	vi,
	it as vitestIt,
} from "vitest";
import type { Doc } from "../_generated/dataModel";
import {
	EMPTY_CATEGORIES,
	type ModerationResult,
} from "../ai/providers/moderation";
import { cancelWelcome } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { OUTREACH_EVENT_KEYS } from "./analytics";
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

interface Captured {
	distinctId?: string;
	event: string;
	properties?: Record<string, unknown>;
}

/** What the mocks record and return. */
const h = vi.hoisted(() => ({
	captured: [] as Captured[],
	moderation: null as unknown,
	/** The reply writer fails. */
	replyDown: false,
}));

vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, args: Captured) => {
			h.captured.push(args);
			return Promise.resolve();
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
		start = () => {
			n += 1;
			return Promise.resolve(`wf_started_${n}` as never);
		};
		cancel = () => Promise.resolve();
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
			create: (body: { system: string }) => {
				if (!body.system.includes("private Telegram chat") || h.replyDown) {
					return Promise.reject(new Error("model down"));
				}
				return Promise.resolve({
					content: [{ text: "I'm here.\nHow are you now?", type: "text" }],
					usage: { input_tokens: 0, output_tokens: 0 },
				});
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
async function write(user: SeededUser, secret: string, text: string) {
	await post(user.root, messageUpdate(STRANGER_CHAT, text), secret);
	await processSoon(user.root);
}

describe("telegram_inbound", () => {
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
