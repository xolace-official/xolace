// @vitest-environment edge-runtime
/**
 * Failure modes: someone is reminded who never asked, or twice, or after they came back,
 * changed their mind or had a hard session; the lock screen says which question; one is
 * promised to someone Xolace can't reach.
 */
import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	cancelWelcome,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

interface Push {
	notification: { body: string; data: Record<string, string>; title: string };
}
const pushes = vi.hoisted(() => [] as Push[]);
vi.mock("../posthog", () => ({ posthog: { capture: vi.fn() } }));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	sendPushToProfile: (_ctx: unknown, args: Push) => {
		pushes.push(args);
		return Promise.resolve(1);
	},
}));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const HOUR_MS = 3_600_000;
const NOW = Date.UTC(2026, 5, 10, 12);
/** The rule itself, not the constant that keeps it: 3 days, as the ticket has it. */
const DUE = NOW + 3 * 24 * HOUR_MS;
const QUESTION = "What has changed since the funeral?";
const { keep, offer, remind } = api.keptQuestions;

let user: SeededUser;
let sessionId: Id<"sessions">;

const setNotifications = (
	change: Partial<Doc<"preferences">["notifications"]>
) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (!prefs) {
			throw new Error("no preferences row");
		}
		await ctx.db.patch("preferences", prefs._id, {
			notifications: { ...prefs.notifications, ...change },
		});
	});

/** A finished, calm reflection that offers `text`, and the offer taken. */
async function keepOne(text = QUESTION): Promise<Id<"sessions">> {
	const id = await seedSession(user.root, user.profileId, {
		confirmationState: "confirmed",
		safeguardLevel: "none",
		state: "completed",
	});
	await seedMetadata(user.root, id, user.profileId, { safeguardLevel: "none" });
	await user.root.run(async (ctx) => {
		const comeBackQuestionId = await ctx.db.insert("opening_questions", {
			active: true,
			comeBack: true,
			editedBy: "admin",
			text,
			updatedAt: NOW,
		});
		await ctx.db.patch("sessions", id, { comeBackQuestionId });
	});
	await user.t.mutation(keep.keep, { sessionId: id });
	return id;
}
const ask = (on = true) => user.t.mutation(remind.choose, { on, sessionId });
/** Lets everything due by `at` run, with the few hops a delivery takes after it. */
const until = async (at: number) => {
	await vi.advanceTimersByTimeAsync(at - Date.now());
	for (let hop = 0; hop < 10; hop++) {
		await user.root.finishInProgressScheduledFunctions();
		await vi.advanceTimersByTimeAsync(500);
	}
};
/** A reflection with words since they kept it. */
const comeBack = () =>
	seedSession(user.root, user.profileId, {
		createdAt: Date.now(),
		rawInputLength: 12,
		safeguardLevel: "none",
		updatedAt: Date.now(),
	});
const onToday = () => user.t.query(keep.get, {});
const kept = () =>
	user.root.run((ctx) => ctx.db.query("kept_questions").first());

beforeEach(async () => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("KEPT_QUESTIONS_ENABLED", "true");
	pushes.length = 0;
	user = await asNewUser();
	user.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	workpoolTest.register(user.root, "outreachPush");
	await cancelWelcome(user.root);
	await setNotifications({ enabled: true, gentleReturn: true });
	sessionId = await keepOne();
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

it("is off until they ask, then comes once, 3 days on, naming neither the question nor a feeling", async () => {
	expect(await user.t.query(offer.get, { sessionId })).toMatchObject({
		remindBy: ["push"],
		reminder: false,
	});
	await ask();
	await ask();
	expect(await user.t.query(offer.get, { sessionId })).toMatchObject({
		reminder: true,
	});
	await until(DUE - HOUR_MS);
	expect(pushes).toEqual([]);
	await until(DUE + 24 * HOUR_MS);
	expect(pushes).toHaveLength(1);
	const [{ notification }] = pushes;
	expect(notification).toMatchObject({
		body: "You asked me to remind you: the question you kept is here, whenever you're ready.",
		// What shipped builds know, which lands on Today, and what new ones open.
		data: { keptId: (await kept())?._id, type: "gentle_return" },
		title: "Xolace",
	});
	expect(JSON.stringify(notification)).not.toContain("funeral");
});

it("never comes to someone who didn't ask", async () => {
	await until(DUE + 24 * HOUR_MS);
	expect(pushes).toEqual([]);
});

it("comes once when they turn it off and on again", async () => {
	await ask();
	await until(NOW + HOUR_MS);
	await ask(false);
	await ask();
	await until(DUE);
	expect(pushes).toEqual([]);
	await until(DUE + 2 * HOUR_MS);
	expect(pushes).toHaveLength(1);
});

describe("isn't sent", () => {
	const staff = (active: boolean) =>
		user.root.run(async (ctx) => {
			const row = await ctx.db.query("kept_questions").first();
			if (row) {
				await ctx.db.patch("opening_questions", row.questionId, { active });
			}
		});
	it.each<[string, () => Promise<unknown>]>([
		["once they reflected since", comeBack],
		[
			"once they let it go",
			async () => {
				const row = await kept();
				await user.t.mutation(keep.letGo, {
					keptId: row?._id as Id<"kept_questions">,
				});
			},
		],
		["once they kept another", () => keepOne("And now?")],
		["once they turned it off", () => ask(false)],
		[
			"with gentle reminders off",
			() => setNotifications({ gentleReturn: false }),
		],
		["with notifications off", () => setNotifications({ enabled: false })],
		["once staff switched the question off", () => staff(false)],
		[
			"with the kept question's switch off",
			async () => vi.stubEnv("KEPT_QUESTIONS_ENABLED", undefined),
		],
		[
			// Past the outreach layer's own 72 hours: only `heldBack` still holds it.
			"after a hard session, days later",
			() =>
				seedSession(user.root, user.profileId, {
					createdAt: Date.now(),
					safeguardLevel: "elevated",
				}),
		],
	])("%s", async (_, change) => {
		await ask();
		await until(NOW + HOUR_MS);
		await change();
		await until(DUE + 24 * HOUR_MS);
		expect(pushes).toEqual([]);
	});

	it("on a day another reminder used up", async () => {
		await ask();
		await until(DUE - HOUR_MS);
		// The limiter starts a person's first day at a random point in it. At 0, it starts now.
		const random = vi.spyOn(Math, "random").mockReturnValue(0);
		await user.root.mutation(internal.outreach.enqueue.enqueue, {
			content: { body: "Still here." },
			emotionalProfileId: user.profileId,
			intent: "gentle_return",
			provenance: { triggerReason: "gentle_return" },
		});
		random.mockRestore();
		await until(DUE + HOUR_MS);
		expect(pushes.map((p) => p.notification.body)).toEqual(["Still here."]);
	});
});

describe.each(["checkGentleReturn", "checkPatternNudge"] as const)(
	"%s, the day before",
	(job) => {
		/** How many nudges it has written, two days and more since they were last here. */
		const nudges = async () => {
			await setNotifications({ patternNudge: true });
			await until(DUE - 20 * HOUR_MS);
			const at = new Date();
			await user.root.run((ctx) =>
				ctx.db.patch("emotional_profiles", user.profileId, {
					lastSessionAt: NOW,
					typicalUsagePattern: {
						dayOfWeek: at.getUTCDay(),
						hourOfDay: at.getUTCHours(),
					},
				})
			);
			await user.root.mutation(internal.jobs.notificationTriggers[job], {});
			const scheduled = await user.root.run((ctx) =>
				ctx.db.system.query("_scheduled_functions").collect()
			);
			return scheduled.filter(({ name }) =>
				name.includes("generateNotification")
			).length;
		};

		it("leaves the day's one notification to the reminder they asked for", async () => {
			await ask();
			expect(await nudges()).toBe(0);
		});

		it("nudges as ever once they came back, when the reminder can't go", async () => {
			await ask();
			await until(NOW + HOUR_MS);
			await comeBack();
			expect(await nudges()).toBe(1);
		});

		it("nudges as ever when they asked for none", async () => {
			expect(await nudges()).toBe(1);
		});
	}
);

describe("due in their quiet hours", () => {
	// Due at noon UTC: 1 am in Auckland, held there until 8 am.
	const MORNING = DUE + 8 * HOUR_MS;
	beforeEach(async () => {
		await setNotifications({
			quietWindow: { dontReachAfter: 21, dontReachBefore: 8 },
			timezone: "Pacific/Auckland",
		});
		await ask();
		await until(DUE + HOUR_MS);
		expect(pushes).toEqual([]);
	});

	it("waits until they end", async () => {
		expect((await kept())?.remindAt).toBe(MORNING);
		expect(await onToday()).toMatchObject({ remindAt: MORNING });
		await until(MORNING);
		expect(pushes).toHaveLength(1);
	});

	it.each<[string, () => unknown]>([
		["they turn it off", () => ask(false)],
		[
			"the switch goes off",
			() => vi.stubEnv("KEPT_QUESTIONS_ENABLED", undefined),
		],
		[
			"they have a hard session",
			() =>
				seedSession(user.root, user.profileId, {
					createdAt: Date.now(),
					safeguardLevel: "elevated",
				}),
		],
	])("never goes if meanwhile %s", async (_, change) => {
		await change();
		await until(MORNING + HOUR_MS);
		expect(pushes).toEqual([]);
	});
});

describe("a question gets one at most", () => {
	it("so turned off as it waits for the morning, it can't be asked for again", async () => {
		await setNotifications({
			quietWindow: { dontReachAfter: 21, dontReachBefore: 8 },
			timezone: "Pacific/Auckland",
		});
		await ask();
		await until(DUE + HOUR_MS);
		await ask(false);
		await ask();
		expect((await kept())?.remindAt).toBeUndefined();
		expect(await user.t.query(offer.get, { sessionId })).toMatchObject({
			remindable: false,
			reminder: false,
		});
		await until(DUE + 9 * HOUR_MS);
		expect(pushes).toEqual([]);
	});

	it("so once it has come, it is neither on nor offered", async () => {
		await ask();
		await until(DUE + HOUR_MS);
		expect(pushes).toHaveLength(1);
		await ask(false);
		await ask();
		expect((await kept())?.remindAt).toBeUndefined();
		expect(await user.t.query(offer.get, { sessionId })).toMatchObject({
			remindable: false,
			reminder: false,
		});
	});
});

it("isn't offered with under three days before the question lapses", async () => {
	vi.setSystemTime(NOW + 11 * 24 * HOUR_MS - HOUR_MS);
	expect(await user.t.query(offer.get, { sessionId })).toMatchObject({
		remindable: true,
	});
	vi.setSystemTime(NOW + 11 * 24 * HOUR_MS);
	expect(await user.t.query(offer.get, { sessionId })).toMatchObject({
		remindable: false,
	});
	await ask();
	expect((await kept())?.remindAt).toBeUndefined();
});

describe("on Today", () => {
	it("says one is coming only while it can still go", async () => {
		await ask();
		expect(await onToday()).toMatchObject({ remindAt: DUE });
		await setNotifications({ enabled: false });
		expect(await onToday()).not.toHaveProperty("remindAt");
		await setNotifications({ enabled: true });
		expect(await onToday()).toMatchObject({ remindAt: DUE });
		await comeBack();
		expect(await onToday()).toMatchObject({ text: QUESTION });
		expect(await onToday()).not.toHaveProperty("remindAt");
	});

	it("shows nothing after a hard session, and both again if that hold lifts in time", async () => {
		await ask();
		await until(NOW + HOUR_MS);
		const hard = await seedSession(user.root, user.profileId, {
			createdAt: Date.now(),
			safeguardLevel: "elevated",
		});
		expect(await onToday()).toBeNull();
		await user.root.run((ctx) => ctx.db.delete("sessions", hard));
		expect(await onToday()).toMatchObject({ remindAt: DUE, text: QUESTION });
		await until(DUE + HOUR_MS);
		expect(pushes).toHaveLength(1);
	});
});

it("isn't promised to someone it couldn't reach", async () => {
	await setNotifications({ enabled: false });
	expect(await user.t.query(offer.get, { sessionId })).toMatchObject({
		remindBy: [],
	});
});

it("is nobody else's to turn on or off", async () => {
	const kofi = await asNewUser(2, user.root);
	await kofi.t.mutation(remind.choose, { on: true, sessionId });
	// One of this person's own calls, sent once the phone is someone else's.
	await user.t.mutation(remind.choose, {
		clerkUserId: "someone",
		on: true,
		sessionId,
	});
	expect((await kept())?.remindAt).toBeUndefined();
	await ask();
	await kofi.t.mutation(remind.choose, { on: false, sessionId });
	expect((await kept())?.remindAt).toBe(DUE);
});
