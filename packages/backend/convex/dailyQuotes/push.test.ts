// @vitest-environment edge-runtime
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { seedSession } from "../test/fixtures.helpers";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	noopJob,
	posthogMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { DAILY_QUOTE_COPY, openingWords } from "./copy";

interface Sent {
	emotionalProfileId: string;
	notification: {
		body: string;
		data: Record<string, unknown>;
		title: string;
	};
}

const h = vi.hoisted(() => ({
	plus: false,
	pushes: [] as Sent[],
	telegram: { configured: false, sends: [] as Doc<"outreach">[] },
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(() => h.plus));
vi.mock("../posthog", () => posthogMock());
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	prunePushDeviceHistory: async () => null,
	pushNotifications: {
		recordToken: async () => null,
		removeToken: async () => null,
	},
	sendPushToProfile: (_ctx: unknown, args: Sent) => {
		h.pushes.push(args);
		return Promise.resolve(1);
	},
}));
vi.mock("../streamSetup", async (orig) => ({
	...(await orig<typeof import("../streamSetup")>()),
	addToXolaceChannel: noopJob(),
}));
vi.mock("../outreach/adapters", async (orig) => {
	const real = await orig<typeof import("../outreach/adapters")>();
	const { push } = real.ADAPTERS;
	if (!push) {
		throw new Error("push adapter missing");
	}
	return {
		...real,
		ADAPTERS: {
			...real.ADAPTERS,
			telegram: {
				channel: "telegram",
				configured: () => h.telegram.configured,
				deliveryMode: "push",
				pool: push.pool,
				send: (
					_ctx: unknown,
					_delivery: unknown,
					outreach: Doc<"outreach">
				) => {
					h.telegram.sends.push(outreach);
					return Promise.resolve({
						providerChatId: "1",
						providerMessageId: "2",
					});
				},
			},
		},
	};
});

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const START = Date.UTC(2026, 10, 13, 7, 0);
const MORNING = 8 * HOUR;
const CURATED =
	"You don't have to carry the whole day at once. Set one thing down, and see what's lighter.";

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(START);
	h.plus = false;
	h.pushes.length = 0;
	h.telegram.configured = false;
	h.telegram.sends.length = 0;
});
afterEach(() => vi.useRealTimers());

const dayStart = (n: number) => START - 7 * HOUR + n * DAY;
const dateOf = (n: number) =>
	new Date(dayStart(n)).toISOString().split("T")[0] as string;

const setNotifications = (
	user: SeededUser,
	notifications: Partial<Doc<"preferences">["notifications"]>
) =>
	user.root.run(async (ctx) => {
		const p = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!p) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", p._id, {
			notifications: { ...p.notifications, ...notifications },
		});
	});

const prefsOf = (user: SeededUser) =>
	user.root.run(async (ctx) => {
		const p = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!p) {
			throw new Error("no preferences row");
		}
		return p;
	});

const rowOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("daily_quote_pushes")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique()
	);

const outreachOf = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("outreach")
			.withIndex("by_profile_created", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

async function settleSignup(user: SeededUser): Promise<void> {
	await drain(user);
	vi.setSystemTime(START);
}

function register(user: SeededUser): void {
	user.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	workpoolTest.register(user.root, "outreachPush");
}

async function subscribed(
	slot: "morning" | "afternoon" | "evening" = "morning"
): Promise<SeededUser> {
	const user = await asNewUser();
	register(user);
	await settleSignup(user);
	await setNotifications(user, { enabled: true, timezone: "UTC" });
	await user.t.mutation(api.preferences.update, {
		notificationDailyQuote: { enabled: true, slot },
	});
	return user;
}

async function seedQuote(
	user: SeededUser,
	n: number,
	type: "curated" | "session" = "curated",
	text = CURATED
): Promise<Id<"daily_quotes">> {
	return await user.root.run((ctx) =>
		ctx.db.insert("daily_quotes", {
			createdAt: dayStart(n),
			date: dateOf(n),
			emotionalProfileId: user.profileId,
			isPremium: type === "session",
			text,
			type,
		})
	);
}

const sweep = (user: SeededUser) =>
	user.root.mutation(internal.dailyQuotes.push.sweep, {});

const drain = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

async function morning(
	user: SeededUser,
	n: number,
	{ made = true }: { made?: boolean } = {}
): Promise<{ pushes: number; quoteId: Id<"daily_quotes"> | null }> {
	const quoteId = made ? await seedQuote(user, n) : null;
	vi.setSystemTime(dayStart(n) + MORNING + 5 * MINUTE);
	const before = h.pushes.length;
	await sweep(user);
	await drain(user);
	return { pushes: h.pushes.length - before, quoteId };
}

describe("the push", () => {
	it("sends a curated quote's opening words and opens Quotes on it", async () => {
		const user = await subscribed();
		const { pushes, quoteId } = await morning(user, 0);
		expect(pushes).toBe(1);
		expect(h.pushes[0]?.notification).toMatchObject({
			body: `“${openingWords(CURATED)}”`,
			data: { quoteId, screen: "quotes", type: "daily_quote" },
			title: DAILY_QUOTE_COPY.title,
		});
		const [outreach] = await outreachOf(user);
		expect(outreach).toMatchObject({
			intent: "daily_quote",
			moment: { kind: "daily_quote", quoteId },
			variants: { telegram: { body: DAILY_QUOTE_COPY.title, quote: CURATED } },
		});
	});

	it("sends a personalised quote's opening words in the push but keeps them out of Telegram", async () => {
		h.plus = true;
		const user = await subscribed();
		const words = "What you named on Tuesday is still worth naming.";
		const sessionQuote = await seedQuote(user, 0, "session", words);
		await morning(user, 0);
		expect(h.pushes[0]?.notification).toMatchObject({
			body: `“${openingWords(words)}”`,
			data: { quoteId: sessionQuote, screen: "quotes" },
			title: DAILY_QUOTE_COPY.title,
		});
		const [outreach] = await outreachOf(user);
		expect(outreach?.variants).toEqual({
			telegram: { body: DAILY_QUOTE_COPY.personal },
		});
	});

	it("waits out the quiet window, and stands down if the quote is opened meanwhile", async () => {
		const user = await subscribed();
		await setNotifications(user, {
			quietWindow: { dontReachAfter: 22, dontReachBefore: 10 },
		});
		const quoteId = await seedQuote(user, 0);
		vi.setSystemTime(dayStart(0) + MORNING + 5 * MINUTE);
		await sweep(user);
		const [deferred] = await outreachOf(user);
		expect(deferred?.sendAt).toBe(dayStart(0) + 10 * HOUR);

		vi.setSystemTime(dayStart(0) + 9 * HOUR);
		await user.t.mutation(api.dailyQuotes.opened.markOpened, { quoteId });
		await drain(user);
		expect(h.pushes).toHaveLength(0);
		expect(await outreachOf(user)).toMatchObject([
			{ outcome: "suppressed", suppressedReason: "moment_seen" },
		]);
	});

	it("holds through a crisis and doesn't count it against the person", async () => {
		const user = await subscribed();
		const sessionId = await seedSession(user.root, user.profileId);
		await user.root.run((ctx) =>
			ctx.db.insert("escalation_events", {
				actionTaken: "resources_shown",
				createdAt: dayStart(0),
				emotionalProfileId: user.profileId,
				resourcesPresented: [],
				reviewedByHuman: false,
				sessionId,
				triggerConfidence: 0.9,
				triggerEvidence: "test",
				triggerType: "explicit_crisis_language",
			})
		);
		await user.root.run(async (ctx) => {
			const row = await ctx.db
				.query("daily_quote_pushes")
				.withIndex("by_profile", (q) =>
					q.eq("emotionalProfileId", user.profileId)
				)
				.unique();
			if (row) {
				await ctx.db.patch("daily_quote_pushes", row._id, { ignored: 3 });
			}
		});
		const { pushes } = await morning(user, 0);
		expect(pushes).toBe(0);
		expect(await outreachOf(user)).toMatchObject([
			{ outcome: "suppressed", suppressedReason: "escalation_active" },
		]);
		const row = await rowOf(user);
		expect(row?.ignored).toBe(3);
		expect(row?.lastOutreachId).toBeUndefined();
	});

	it("stops for a deleted account", async () => {
		const user = await subscribed();
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "deleted" })
		);
		expect((await morning(user, 0)).pushes).toBe(0);
		expect(await rowOf(user)).toBeNull();
	});
});

describe("the backoff", () => {
	it("goes every other day after 5 ignored, then pauses after 10 with one last line", async () => {
		const user = await subscribed();
		const perDay: number[] = [];
		for (let n = 0; n < 17; n++) {
			perDay.push((await morning(user, n)).pushes);
		}
		expect(perDay).toEqual([1, 1, 1, 1, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 1, 0]);
		expect(h.pushes.at(-1)?.notification).toMatchObject({
			data: { type: "daily_quote" },
		});
		expect(h.pushes.at(-1)?.notification.data).not.toHaveProperty("screen");
		expect((await prefsOf(user)).notifications.dailyQuote).toEqual({
			enabled: false,
			pausedAt: dayStart(15) + MORNING + 5 * MINUTE,
			slot: "morning",
		});
		expect(await rowOf(user)).toBeNull();
	});

	it("a reaction counts as opening, for builds before markOpened", async () => {
		const user = await subscribed();
		const { quoteId } = await morning(user, 0);
		if (!quoteId) {
			throw new Error("no quote");
		}
		await user.t.mutation(api.dailyQuotes.react, {
			quoteId,
			reaction: "resonates",
		});
		await morning(user, 1);
		expect((await rowOf(user))?.ignored).toBe(0);
	});
});

describe("the setting", () => {
	it("turning it on makes the schedule, off removes it, and on again clears a pause", async () => {
		const user = await subscribed("evening");
		expect((await rowOf(user))?.dueAt).toBe(dayStart(0) + 19 * HOUR);

		await user.t.mutation(api.preferences.update, {
			notificationDailyQuote: { enabled: false, slot: "evening" },
		});
		expect(await rowOf(user)).toBeNull();

		await setNotifications(user, {
			dailyQuote: { enabled: false, pausedAt: 1, slot: "evening" },
		});
		await user.t.mutation(api.preferences.update, {
			notificationDailyQuote: { enabled: true, slot: "morning" },
		});
		expect((await prefsOf(user)).notifications.dailyQuote).toEqual({
			enabled: true,
			slot: "morning",
		});
		expect(await rowOf(user)).toMatchObject({
			dueAt: dayStart(0) + MORNING,
			ignored: 0,
		});
	});

	it("asking for push for it alone registers the device and changes no preference", async () => {
		const user = await asNewUser();
		await settleSignup(user);
		const before = (await prefsOf(user)).notifications;
		await user.t.mutation(api.notifications.registerToken, {
			autoEnable: false,
			pushToken: "ExponentPushToken[quote]",
		});
		expect((await prefsOf(user)).notifications).toEqual(before);
		await user.t.mutation(api.notifications.registerToken, {
			pushToken: "ExponentPushToken[quote]",
		});
		expect((await prefsOf(user)).notifications).toMatchObject({
			chat: true,
			enabled: true,
			gentleReturn: true,
		});
	});

	it("an old client echoing its notifications back keeps the setting", async () => {
		const user = await subscribed();
		const { notifications } = await prefsOf(user);
		await user.t.mutation(api.preferences.update, {
			notifications: { ...notifications, gentleReturn: true },
		});
		expect((await prefsOf(user)).notifications.dailyQuote).toEqual({
			enabled: true,
			slot: "morning",
		});
		expect(await rowOf(user)).not.toBeNull();
	});
});

describe("migration from the on-device reminders", () => {
	async function legacy(
		quotes: Partial<NonNullable<Doc<"preferences">["quotes"]>>
	): Promise<SeededUser> {
		const user = await asNewUser();
		await settleSignup(user);
		await setNotifications(user, { enabled: true, timezone: "UTC" });
		const prefs = await prefsOf(user);
		await user.root.run((ctx) =>
			ctx.db.patch("preferences", prefs._id, {
				quotes: {
					notificationEnabled: true,
					shownQuoteIds: [],
					themes: ["rest"],
					...quotes,
				},
			})
		);
		return user;
	}

	it("carries an opt-in over at the same slot, once", async () => {
		const user = await legacy({ notificationTime: "evening" });
		const adopted = await user.t.mutation(
			api.dailyQuotes.pushSettings.adoptLegacyReminders,
			{}
		);
		expect(adopted).toEqual({ enabled: true, slot: "evening" });
		expect(await rowOf(user)).toMatchObject({
			dueAt: dayStart(0) + 19 * HOUR,
			ignored: 0,
		});
		expect(
			await user.t.mutation(
				api.dailyQuotes.pushSettings.adoptLegacyReminders,
				{}
			)
		).toEqual({ enabled: true, slot: "evening" });
	});

	it("leaves off whoever had them off, at no time, or never set them", async () => {
		for (const quotes of [
			{ notificationEnabled: false, notificationTime: "morning" },
			{ notificationTime: "none" },
			{ notificationTime: undefined },
		]) {
			const user = await legacy(quotes);
			expect(
				await user.t.mutation(
					api.dailyQuotes.pushSettings.adoptLegacyReminders,
					{}
				)
			).toBeNull();
			expect(await rowOf(user)).toBeNull();
		}
		const fresh = await asNewUser();
		expect(
			await fresh.t.mutation(
				api.dailyQuotes.pushSettings.adoptLegacyReminders,
				{}
			)
		).toBeNull();
	});

	it("never overrides a choice already made", async () => {
		const user = await legacy({ notificationTime: "morning" });
		await user.t.mutation(api.preferences.update, {
			notificationDailyQuote: { enabled: false, slot: "afternoon" },
		});
		expect(
			await user.t.mutation(
				api.dailyQuotes.pushSettings.adoptLegacyReminders,
				{}
			)
		).toEqual({ enabled: false, slot: "afternoon" });
		expect(await rowOf(user)).toBeNull();
	});
});

describe("Telegram", () => {
	async function linked(plan: "free" | "plus"): Promise<SeededUser> {
		const user = await subscribed();
		h.telegram.configured = true;
		await asAdmin(9, user.root).mutation(
			api.admin.outreachChannels.setChannelConfig,
			{ channel: "telegram", enabled: true, plan }
		);
		await user.root.run((ctx) =>
			ctx.db.insert("channel_identities", {
				channel: "telegram",
				emotionalProfileId: user.profileId,
				externalId: "42",
				linkedAt: Date.now(),
				status: "active",
				tokenIdentifier: "test|42",
			})
		);
		await setNotifications(user, { channelOrder: ["telegram", "push"] });
		return user;
	}

	it("reaches a linked person there when the channel is open to them", async () => {
		const user = await linked("free");
		await morning(user, 0);
		expect(h.pushes).toHaveLength(0);
		expect(h.telegram.sends).toHaveLength(1);
		expect(h.telegram.sends[0]?.variants?.telegram?.quote).toBe(CURATED);
	});
});
