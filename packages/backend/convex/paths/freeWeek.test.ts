// @vitest-environment edge-runtime
/**
 * One kindling a week without Plus (#1335), from the end of a session to the
 * kindling on Today, with the real rate limiter and only the model mocked.
 *
 * Fake timers, as in `settingUp.test.ts`: the queued run would otherwise race
 * each assertion.
 */

import workpoolTest from "@convex-dev/workpool/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	scheduledCalls,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	anthropicMock,
	ragMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { must } from "../test/must.helpers";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;

const WHY =
	"You said the mornings are the hardest, so this is one slow minute before the day starts.";
const reply = (...actionTypes: string[]) =>
	JSON.stringify(
		actionTypes.map((actionType, i) => ({ actionType, order: i + 1, why: WHY }))
	);
const GOOD = reply("breathing", "xolacer", "bridge");

const stub = vi.hoisted(() => ({
	events: [] as { event: string; properties: Record<string, unknown> }[],
	isPlus: false,
	reply: "" as string | Error,
}));

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, e: (typeof stub.events)[number]) => {
			stub.events.push(e);
			return Promise.resolve();
		},
	},
}));
vi.mock("../rag", () => ragMock());
vi.mock("../ai/providers/anthropic", async (orig) => ({
	...(await orig<typeof import("../ai/providers/anthropic")>()),
	...anthropicMock(() => stub.reply),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => stub.isPlus));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

beforeEach(() => {
	vi.useFakeTimers();
	// The limiter starts a day at random: here, at the first kindling.
	vi.spyOn(Math, "random").mockReturnValue(0);
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	vi.stubEnv("KINDLING_FREE_WEEKLY", "true");
	stub.events = [];
	stub.isPlus = false;
	stub.reply = GOOD;
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
});

async function newUser(): Promise<SeededUser> {
	const user = await asNewUser();
	user.root.registerComponent(
		"rateLimiter",
		rateLimiterSchema,
		rateLimiterModules
	);
	workpoolTest.register(user.root, "outreachPush");
	return user;
}

type Reading = Partial<
	Pick<Doc<"emotional_metadata">, "safeguardLevel" | "supportNeed">
>;

/** A session ready to end, that earns a kindling unless `reading` says not. */
async function session(user: SeededUser, reading: Reading = {}) {
	const sessionId = await seedSession(user.root, user.profileId, {
		state: "confirmed",
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		suggestedSpecialty: "burnout",
		supportNeed: "light",
		...reading,
	});
	return sessionId;
}

const NEW_APP = { withFree: true };
interface App {
	withFree?: boolean;
}

const end = (user: SeededUser, sessionId: Id<"sessions">, app: App = NEW_APP) =>
	user.t.mutation(api.sessions.completeSession, { sessionId, ...app });

/** Runs what ending the session queued, as the scheduler would. */
async function run(user: SeededUser, sessionId: Id<"sessions">) {
	const queued = (await scheduledCalls(user.root)).filter(
		(c) =>
			c.name.endsWith("ai/paths/generate:run") && c.args.sessionId === sessionId
	);
	await user.root.action(
		internal.ai.paths.generate.run,
		must(queued.at(-1), "a queued run").args as {
			emotionalProfileId: Id<"emotional_profiles">;
			sessionId: Id<"sessions">;
		}
	);
}

async function endAndRun(user: SeededUser, app?: App, reading?: Reading) {
	const sessionId = await session(user, reading);
	await end(user, sessionId, app);
	await run(user, sessionId);
	return sessionId;
}

const active = async (user: SeededUser) =>
	(await user.t.query(api.paths.getActive, NEW_APP))?.sessionId ?? null;
const settingUp = async (user: SeededUser, app: App = NEW_APP) =>
	(await user.t.query(api.paths.settingUp.get, app))?.sessionId ?? null;
const later = (ms: number) => vi.setSystemTime(Date.now() + ms);

/** The kindling events since the last call, as `[event, reason, tier]`. */
const sent = () => {
	const events = stub.events.filter((e) => e.event.startsWith("path_"));
	stub.events = [];
	return events.map((e) => [e.event, e.properties.reason, e.properties.tier]);
};

const PEAK = {
	level: "crisis",
	triggerConfidence: 1,
	triggerEvidence: "Phrase matched.",
	triggerType: "crisis_keywords",
} as const;

/** A crisis recorded as every source records one. */
const escalate = (
	user: SeededUser,
	from: Partial<
		Pick<Doc<"escalation_events">, "followUpCardId" | "sessionId" | "source">
	>
) =>
	user.root.mutation(internal.escalation.events.create, {
		actionTaken: "crisis_line_presented",
		emotionalProfileId: user.profileId,
		resourcesPresented: [],
		triggerConfidence: 1,
		triggerEvidence: "Phrase matched.",
		triggerType: "crisis_keywords",
		...from,
	});

const plusLine = async (user: SeededUser) =>
	must(await user.t.query(api.paths.getActive, NEW_APP), "a kindling").plusLine;

const said = (user: SeededUser, sessionId: Id<"sessions">, seq = 0) =>
	user.root.run((ctx) =>
		ctx.db.insert("talk_turns", {
			role: "person",
			seq,
			sessionId,
			text: "Something said out loud.",
		})
	);

const WEEK_USED = ["path_no_ship", "free_week_used", "free"];
const MADE = ["path_generated", undefined, "free"];

describe("a free user's week", () => {
	it("open: their session sets one up, then it's ready, as on Plus", async () => {
		const user = await newUser();
		const sessionId = await session(user);

		await end(user, sessionId);
		expect(await settingUp(user)).toBe(sessionId);
		expect(await active(user)).toBeNull();

		await run(user, sessionId);
		expect(await settingUp(user)).toBeNull();
		expect(await active(user)).toBe(sessionId);
		expect(sent()).toContainEqual(MADE);
	});

	it("open: sitting with an exercise to the end earns one too", async () => {
		const user = await newUser();
		const sessionId = await session(user);
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, {
				pathChosen: "solo",
				state: "path_in_progress",
			})
		);

		await user.t.mutation(api.sessions.completePath, {
			pathCompleted: true,
			sessionId,
			...NEW_APP,
		});
		await run(user, sessionId);

		expect(await active(user)).toBe(sessionId);
	});

	it("used for 7 days from the kindling, then open again", async () => {
		const user = await newUser();
		const first = await endAndRun(user);
		sent();

		later(WEEK - 1);
		const second = await session(user);
		await end(user, second);
		expect(await settingUp(user)).toBeNull();
		await run(user, second);
		expect(sent()).toEqual([WEEK_USED]);
		expect(await active(user)).toBe(first);

		later(1);
		const third = await endAndRun(user);
		expect(await active(user)).toBe(third);
	});

	it("says it was used the same day too, never the daily limit", async () => {
		const user = await newUser();
		await endAndRun(user);
		sent();

		later(MINUTE);
		await endAndRun(user);

		expect(sent()).toEqual([WEEK_USED]);
	});

	it("stays used after they dismiss the kindling", async () => {
		const user = await newUser();
		await endAndRun(user);
		const kindling = must(
			await user.t.query(api.paths.getActive, NEW_APP),
			"a kindling"
		);
		await user.t.mutation(api.paths.dismiss, { pathId: kindling._id });
		sent();

		later(2 * DAY);
		await endAndRun(user);

		expect(await active(user)).toBeNull();
		expect(sent()).toEqual([WEEK_USED]);
	});

	it("counts a kindling made on Plus once Plus ends", async () => {
		const user = await newUser();
		stub.isPlus = true;
		const onPlus = await endAndRun(user);
		stub.isPlus = false;
		sent();

		later(3 * DAY);
		await endAndRun(user);

		expect(sent()).toEqual([WEEK_USED]);
		expect(await active(user)).toBe(onPlus);
	});

	it.each([
		["the model fails", new Error("anthropic down")],
		["too few twigs survive", reply("breathing")],
	])("isn't used up when %s", async (_, bad) => {
		const user = await newUser();
		stub.reply = bad;
		await endAndRun(user);
		expect(await active(user)).toBeNull();
		expect(await settingUp(user)).toBeNull();

		stub.reply = GOOD;
		const next = await endAndRun(user);
		expect(await active(user)).toBe(next);
	});

	it("two sessions ending together make one between them", async () => {
		const user = await newUser();
		const [a, b] = [await session(user), await session(user)];
		await end(user, a);
		await end(user, b);

		await Promise.all([run(user, a), run(user, b)]);

		const made = await user.root.run((ctx) => ctx.db.query("paths").take(10));
		expect(made).toHaveLength(1);
		const events = sent();
		expect(events.filter(([e]) => e === "path_generated")).toEqual([MADE]);
		expect(events.filter(([e]) => e === "path_no_ship")).toEqual([WEEK_USED]);
	});

	it("records nothing for a session that wouldn't have earned one", async () => {
		const user = await newUser();
		await endAndRun(user);
		sent();

		await endAndRun(user, NEW_APP, { supportNeed: "none" });

		expect(sent()).toEqual([]);
	});

	it("a flagged session earns one, never with a try-this twig", async () => {
		const user = await newUser();
		stub.reply = reply("try_brisk_walk", "breathing", "bridge");

		const flagged = await endAndRun(user, NEW_APP, {
			safeguardLevel: "gentle",
		});

		const kindling = await user.t.query(api.paths.getActive, {
			withFree: true,
			withTry: true,
		});
		expect(kindling?.sessionId).toBe(flagged);
		expect(kindling?.twigs.map((t) => t.kind)).toEqual(["breathing", "bridge"]);
	});

	it("carries the quiet Xolace+ line only when nothing flagged its session (#1337)", async () => {
		const user = await newUser();
		const line = async () =>
			must(await user.t.query(api.paths.getActive, NEW_APP), "a kindling")
				.plusLine;

		await endAndRun(user);
		expect(await line()).toBe(true);

		later(WEEK);
		await endAndRun(user, NEW_APP, { safeguardLevel: "gentle" });
		expect(await line()).toBeUndefined();

		later(WEEK);
		const raisedLater = await endAndRun(user);
		expect(await line()).toBe(true);
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", raisedLater, { escalationTriggered: true })
		);
		expect(await line()).toBeUndefined();
		await user.root.run((ctx) =>
			ctx.db.patch("sessions", raisedLater, {
				escalationTriggered: undefined,
				safeguardLevel: "gentle",
			})
		);
		expect(await line()).toBeUndefined();

		// With its Understanding gone nothing says it wasn't flagged.
		later(WEEK);
		const unread = await endAndRun(user);
		expect(await line()).toBe(true);
		await user.root.run(async (ctx) => {
			const understanding = await ctx.db
				.query("emotional_metadata")
				.withIndex("by_session", (q) => q.eq("sessionId", unread))
				.unique();
			await ctx.db.delete(
				"emotional_metadata",
				must(understanding, "an Understanding")._id
			);
		});
		expect(await line()).toBeUndefined();
	});

	it.each<[string, Partial<Doc<"sessions">>, Reading | null]>([
		["at crisis itself", { safeguardLevel: "crisis" }, null],
		["elevated by its Understanding", {}, { safeguardLevel: "elevated" }],
		["gentle by its Understanding", {}, { safeguardLevel: "gentle" }],
	])(
		"loses the Xolace+ line to a later session %s, and only the next kindling has it again (#1337)",
		async (_, flags, reading) => {
			const user = await newUser();
			const line = async () =>
				must(await user.t.query(api.paths.getActive, NEW_APP), "a kindling")
					.plusLine;
			const emptyTalk = () =>
				seedSession(user.root, user.profileId, { entryType: "talk" });

			await endAndRun(user);
			later(HOUR);
			await emptyTalk();
			expect(await line()).toBe(true);

			later(HOUR);
			const flagged = await seedSession(user.root, user.profileId, {
				state: "completed",
				...flags,
			});
			if (reading) {
				await seedMetadata(user.root, flagged, user.profileId, reading);
			}
			expect(await line()).toBeUndefined();

			later(MINUTE);
			await emptyTalk();
			expect(await line()).toBeUndefined();

			later(DAY);
			await end(user, await session(user));
			expect(await line()).toBeUndefined();

			later(WEEK);
			await endAndRun(user);
			expect(await line()).toBe(true);
		}
	);

	it.each(["its own session", "a later session"])(
		'keeps the Xolace+ line off when a "Not quite" lowers the flag on %s (#1337)',
		async (which) => {
			const user = await newUser();
			const line = () => plusLine(user);
			const read = (level: "gentle" | "none") => ({
				safeguardLevel: level,
				sessionId: flagged,
			});
			const readAgain = async (level: "gentle" | "none") => {
				later(MINUTE);
				await user.root.run((ctx) =>
					ctx.db.patch("sessions", flagged, { state: "processing" })
				);
				await user.root.mutation(internal.sessions.deliverMirror, {
					...read(level),
					mirrorModelVersion: "m",
					mirrorText: "Said again.",
					toneUsed: "gentle",
				});
				await user.root.mutation(
					internal.emotionalMetadata.replaceForRefinement,
					{
						...read(level),
						classifierVersion: "c",
						intensity: 0.5,
						primaryEmotion: "sadness",
						primaryEmotionConfidence: 0.8,
						specificity: 0.5,
						thematicTags: [],
						userLanguageTags: [],
					}
				);
			};

			let flagged = await endAndRun(user);
			if (which === "a later session") {
				later(HOUR);
				flagged = await session(user);
			}
			await readAgain("none");
			expect(await line()).toBe(true);

			await readAgain("gentle");
			expect(await line()).toBeUndefined();
			await readAgain("none");
			expect(await line()).toBeUndefined();
			await readAgain("none");
			expect(await line()).toBeUndefined();

			later(WEEK);
			await endAndRun(user);
			expect(await line()).toBe(true);
		}
	);

	it.each(["elevated", "crisis"] as const)(
		"loses the Xolace+ line to a talk raised to %s, from the moment it is and whether or not it's ever processed (#1337)",
		async (level) => {
			const user = await newUser();
			const line = async () =>
				must(await user.t.query(api.paths.getActive, NEW_APP), "a kindling")
					.plusLine;
			const peak = {
				level,
				triggerConfidence: 1,
				triggerEvidence: "Phrase matched.",
				triggerType: "crisis_keywords" as const,
			};
			const talk = (talkSafety?: Doc<"sessions">["talkSafety"]) =>
				seedSession(user.root, user.profileId, {
					entryType: "talk",
					state: "initiated",
					talkSafety,
				});
			const hangUp = (sessionId: Id<"sessions">) =>
				user.t.mutation(api.talk.session.end, { sessionId });
			const stateOf = async (sessionId: Id<"sessions">) =>
				(await user.root.run((ctx) => ctx.db.get("sessions", sessionId)))
					?.state;

			await endAndRun(user);
			later(HOUR);
			// Opened at a level from earlier sessions, then hung up unspoken.
			const carried = {
				...peak,
				fromHistory: true,
				level: "elevated" as const,
			};
			await hangUp(await talk(carried));
			expect(await line()).toBe(true);

			later(HOUR);
			const raised = await talk(carried);
			await user.root.run((ctx) =>
				ctx.db.insert("talk_turns", {
					role: "person",
					seq: 0,
					sessionId: raised,
					text: "Something said out loud.",
				})
			);
			expect(await line()).toBe(true);
			await user.root.mutation(internal.talk.safety.raise, {
				peak,
				sessionId: raised,
			});
			expect(await stateOf(raised)).toBe("initiated");
			expect(await line()).toBeUndefined();

			await hangUp(raised);
			expect(await stateOf(raised)).toBe("processing");
			expect(await line()).toBeUndefined();

			later(DAY);
			await hangUp(await talk());
			expect(await line()).toBeUndefined();

			await user.root.mutation(internal.sessions.failSession, {
				errorMessage: "The model is down.",
				sessionId: raised,
			});
			expect(await stateOf(raised)).toBe("error");
			expect(await line()).toBeUndefined();

			later(WEEK);
			await endAndRun(user);
			expect(await line()).toBe(true);
		}
	);

	it("loses the Xolace+ line for good to a talk whose processing is given up on (#1337)", async () => {
		const user = await newUser();
		await endAndRun(user);
		later(HOUR);
		const sessionId = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
		});
		await said(user, sessionId);
		await user.root.mutation(internal.talk.safety.raise, {
			peak: PEAK,
			sessionId,
		});
		await user.t.mutation(api.talk.session.end, {
			mirrorLater: true,
			sessionId,
		});
		const fail = () =>
			user.root.mutation(internal.sessions.failSession, {
				errorMessage: "The model is down.",
				sessionId,
			});
		const retry = () =>
			user.root.mutation(internal.sessions.retryMirrorLater, { sessionId });
		await fail();
		await retry();
		await fail();
		await retry();
		await fail();
		await retry();
		await fail();

		const given = await user.root.run((ctx) =>
			ctx.db.get("sessions", sessionId)
		);
		expect(given?.state).toBe("abandoned");
		expect(given?.safeguardLevel).toBeUndefined();
		expect(await plusLine(user)).toBeUndefined();
		later(DAY);
		await end(user, await session(user));
		expect(await plusLine(user)).toBeUndefined();
	});

	it("loses the Xolace+ line to an older talk reopened since, once it's raised (#1337)", async () => {
		const user = await newUser();
		const older = await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "mirror_delivered",
		});
		await said(user, older);
		const sayMore = () =>
			user.t.mutation(internal.talk.reopen.start, {
				secret: crypto.randomUUID(),
				sessionId: older,
				startedAt: Date.now(),
			});
		const hangUp = () =>
			user.t.mutation(api.talk.session.end, { sessionId: older });
		later(HOUR);
		await endAndRun(user);

		later(HOUR);
		await sayMore();
		expect(await plusLine(user)).toBe(true);
		await hangUp();
		expect(await plusLine(user)).toBe(true);

		later(HOUR);
		await sayMore();
		await said(user, older, 1);
		await user.root.mutation(internal.talk.safety.raise, {
			peak: PEAK,
			sessionId: older,
		});
		expect(await plusLine(user)).toBeUndefined();
		await hangUp();
		expect(await plusLine(user)).toBeUndefined();
	});

	it.each(["gentle", "elevated", "crisis"] as const)(
		"loses the Xolace+ line to an older session read again since as %s (#1337)",
		async (safeguardLevel) => {
			const user = await newUser();
			const older = await seedSession(user.root, user.profileId);
			later(HOUR);
			await endAndRun(user);
			later(HOUR);
			expect(await plusLine(user)).toBe(true);

			await user.root.mutation(internal.sessions.deliverMirror, {
				mirrorModelVersion: "test",
				mirrorText: "A mirror.",
				safeguardLevel,
				sessionId: older,
				toneUsed: "gentle",
			});
			expect(await plusLine(user)).toBeUndefined();
		}
	);

	it("loses the Xolace+ line to an Understanding that lands after its session was left (#1337)", async () => {
		const user = await newUser();
		const left = await seedSession(user.root, user.profileId, {
			state: "abandoned",
		});
		later(MINUTE);
		const next = await session(user);
		later(MINUTE);
		await seedMetadata(user.root, left, user.profileId, {
			safeguardLevel: "gentle",
		});
		await end(user, next);
		await run(user, next);

		expect(await plusLine(user)).toBeUndefined();
	});

	it.each(["letter", "gift", "telegram", "piece", "kit"] as const)(
		"loses the Xolace+ line to a crisis from a %s, until the next kindling (#1337)",
		async (source) => {
			const user = await newUser();
			await endAndRun(user);
			later(HOUR);
			expect(await plusLine(user)).toBe(true);

			await escalate(user, { source });
			expect(await plusLine(user)).toBeUndefined();
			later(DAY);
			await end(user, await session(user));
			expect(await plusLine(user)).toBeUndefined();

			later(WEEK);
			await endAndRun(user);
			expect(await plusLine(user)).toBe(true);
		}
	);

	it("loses the Xolace+ line to a repeat crisis that adds no event of its own (#1337)", async () => {
		const user = await newUser();
		const first = await escalate(user, { source: "letter" });
		later(HOUR);
		await endAndRun(user);
		later(HOUR);
		expect(await escalate(user, { source: "letter" })).toBe(first);
		expect(await plusLine(user)).toBeUndefined();
	});

	it("loses the Xolace+ line to a Telegram crisis on a card that already had one (#1337)", async () => {
		const user = await newUser();
		await endAndRun(user);
		later(HOUR);
		expect(await plusLine(user)).toBe(true);
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, {
				lastTelegramCrisisAt: Date.now(),
			})
		);
		expect(await plusLine(user)).toBeUndefined();
	});

	it("keeps the Xolace+ line through someone else's crisis, and one before the kindling (#1337)", async () => {
		const user = await newUser();
		const before = await seedSession(user.root, user.profileId, {
			safeguardLevel: "crisis",
			state: "completed",
		});
		await escalate(user, { sessionId: before });
		later(HOUR);
		await endAndRun(user);
		later(HOUR);
		const other = await asNewUser(2, user.root);
		const theirs = await seedSession(other.root, other.profileId, {
			safeguardLevel: "crisis",
		});
		await escalate(other, { sessionId: theirs });
		await escalate(other, { source: "letter" });

		expect((await user.t.query(api.paths.getActive, NEW_APP))?.plusLine).toBe(
			true
		);
	});
});

describe("the ready push", () => {
	const notified = async (enabled: boolean) => {
		const user = await newUser();
		await user.root.run(async (ctx) => {
			const prefs = must(
				await ctx.db
					.query("preferences")
					.withIndex("by_profile", (q) =>
						q.eq("emotionalProfileId", user.profileId)
					)
					.unique(),
				"preferences"
			);
			await ctx.db.patch("preferences", prefs._id, {
				notifications: { ...prefs.notifications, enabled },
			});
		});
		await endAndRun(user);
		return sent().some(([event]) => event === "path_notified");
	};

	it("goes out for a free kindling, unless notifications are off", async () => {
		expect(await notified(true)).toBe(true);
		expect(await notified(false)).toBe(false);
	});
});

describe("Plus", () => {
	const activate = (user: SeededUser) => {
		stub.isPlus = true;
		return user.root.mutation(internal.premium.onEntitlementActivated, {
			appUserId: user.profileId,
			entitlementId: "xolace-plus",
			isSandbox: true,
			sourceEventType: "INITIAL_PURCHASE",
		});
	};

	it("ends the weekly limit at once, and keeps the daily one", async () => {
		const user = await newUser();
		await endAndRun(user);
		later(2 * DAY);
		stub.isPlus = true;

		const onPlus = await endAndRun(user);
		expect(await active(user)).toBe(onPlus);
		sent();

		later(MINUTE);
		await endAndRun(user);
		expect(sent()).toEqual([["path_no_ship", "rate_limited", "plus"]]);
		expect(await active(user)).toBe(onPlus);
	});

	it("bought from the session-end pitch a day after makes one for that session, though the week was used", async () => {
		const user = await newUser();
		await endAndRun(user);
		later(DAY);
		const pitched = await endAndRun(user);
		expect(await active(user)).not.toBe(pitched);

		await user.t.mutation(api.paths.requestKindling, { sessionId: pitched });
		await activate(user);
		expect(
			(await user.root.run((ctx) => ctx.db.get("sessions", pitched)))
				?.kindlingSettingUpAt
		).toEqual(expect.any(Number));
		await run(user, pitched);

		expect(await active(user)).toBe(pitched);
	});

	describe("within a day of a kindling, once the daily limit has reset", () => {
		beforeEach(() => {
			vi.spyOn(Math, "random").mockReturnValue(1 - (30 * MINUTE) / DAY);
		});

		const buy = async (
			user: SeededUser,
			sessionId: Id<"sessions">,
			first: "app" | "webhook"
		) => {
			if (first === "webhook") {
				await activate(user);
			}
			await user.t.mutation(api.paths.requestKindling, { sessionId });
			if (first === "app") {
				await activate(user);
			}
		};
		const markOf = async (user: SeededUser, sessionId: Id<"sessions">) =>
			(await user.root.run((ctx) => ctx.db.get("sessions", sessionId)))
				?.kindlingSettingUpAt;

		it.each(["app", "webhook"] as const)(
			"buying makes no second one and never says it's setting one up (the %s first)",
			async (first) => {
				const user = await newUser();
				const free = await endAndRun(user);
				later(HOUR);
				const pitched = await endAndRun(user);
				sent();
				stub.reply = new Error("the model was asked for nothing");

				await buy(user, pitched, first);
				expect(await markOf(user, pitched)).toBeUndefined();
				await run(user, pitched);

				expect(await active(user)).toBe(free);
				expect(sent()).toEqual([["path_no_ship", "rate_limited", "plus"]]);
			}
		);

		it("a free one that lands while the bought one is written still stops it", async () => {
			const user = await newUser();
			const free = await endAndRun(user);
			later(HOUR);
			stub.isPlus = true;

			const written = await user.root.mutation(
				internal.ai.paths.generateDb.write,
				{
					bought: true,
					emotionalProfileId: user.profileId,
					model: "m",
					modelVersion: "v",
					sessionId: await session(user),
					twigs: [{ actionType: "breathing", order: 1, params: {}, why: WHY }],
				}
			);

			expect(written).toEqual({ refused: "rate_limited" });
			expect(await active(user)).toBe(free);
		});

		it("someone already on Plus still gets a second", async () => {
			const user = await newUser();
			stub.isPlus = true;
			await endAndRun(user);
			later(HOUR);

			const second = await endAndRun(user);

			expect(await active(user)).toBe(second);
		});

		it("buying with the switch off still makes one", async () => {
			const user = await newUser();
			await endAndRun(user);
			vi.stubEnv("KINDLING_FREE_WEEKLY", "false");
			later(HOUR);
			const pitched = await endAndRun(user);

			await buy(user, pitched, "app");
			await run(user, pitched);

			expect(await active(user)).toBe(pitched);
		});
	});
});

describe("no free kindling, and no trace of one", () => {
	const nothing = async (app: App) => {
		const user = await newUser();
		const sessionId = await session(user);
		await end(user, sessionId, app);
		expect(await settingUp(user)).toBeNull();
		await run(user, sessionId);
		expect(await active(user)).toBeNull();
		expect(sent()).toEqual([]);
	};

	it("for an app that doesn't say it supports one", () => nothing({}));

	it.each([undefined, "false"])("with the switch at %j", async (value) => {
		vi.stubEnv("KINDLING_FREE_WEEKLY", value);
		await nothing(NEW_APP);
	});

	it("an older app isn't told one is being set up", async () => {
		const user = await newUser();
		await end(user, await session(user));
		expect(await settingUp(user, {})).toBeNull();
	});

	it("switching off keeps the one they have, and a used week goes unrecorded", async () => {
		const user = await newUser();
		const mine = await endAndRun(user);
		sent();
		vi.stubEnv("KINDLING_FREE_WEEKLY", "false");

		later(DAY);
		await endAndRun(user);

		expect(await active(user)).toBe(mine);
		expect(sent()).toEqual([]);
	});

	it("switching off while one is being set up makes none", async () => {
		const user = await newUser();
		const sessionId = await session(user);
		await end(user, sessionId);
		vi.stubEnv("KINDLING_FREE_WEEKLY", "false");

		await run(user, sessionId);

		expect(await active(user)).toBeNull();
		expect(await settingUp(user)).toBeNull();
	});
});

describe("what a user is told of their week (#1336)", () => {
	/** Asked by a phone whose clock is `ahead` of the server's. */
	const week = (user: SeededUser, ahead = 0) =>
		user.t.query(api.paths.week.get, { now: Date.now() + ahead });

	it("open until a kindling is made, then used until 7 days after it", async () => {
		const user = await newUser();
		expect(await week(user)).toEqual({ status: "open" });

		await endAndRun(user);
		const made = must(
			await user.t.query(api.paths.getActive, NEW_APP),
			"a kindling"
		).generatedAt;
		expect(await week(user)).toMatchObject({
			nextFreeAt: made + WEEK,
			status: "used",
		});

		vi.setSystemTime(made + WEEK - 1);
		expect(await week(user)).toMatchObject({ status: "used" });
		// Sent no real time, it's answered for the server's.
		expect(await week(user, Number.NaN)).toMatchObject({
			now: made + WEEK - 1,
			status: "used",
		});
		vi.setSystemTime(made + WEEK);
		expect(await week(user)).toEqual({ status: "open" });
	});

	it("says buying Plus makes one now only once a day has passed since the last, as buying it does", async () => {
		// The daily limit has reset by then: only the day since the last one counts.
		vi.spyOn(Math, "random").mockReturnValue(1 - (30 * MINUTE) / DAY);
		const user = await newUser();
		await endAndRun(user);

		later(HOUR);
		expect(await week(user)).toMatchObject({
			buyingMakesOne: false,
			status: "used",
		});
		later(DAY - HOUR);
		expect(await week(user)).toMatchObject({
			buyingMakesOne: true,
			status: "used",
		});
	});

	it("answers a phone whose clock is days wrong by the server's", async () => {
		// The daily limit has reset by then: only the day since the last one counts.
		vi.spyOn(Math, "random").mockReturnValue(1 - (30 * MINUTE) / DAY);
		const user = await newUser();
		await endAndRun(user);

		later(HOUR);
		const now = Date.now();
		expect(await week(user, DAY)).toMatchObject({ buyingMakesOne: false });
		// The app counts the days to the due date from `now`, never from the phone's.
		expect(await week(user, 8 * DAY)).toMatchObject({
			now: now + HOUR,
			status: "used",
		});

		later(WEEK);
		expect(await week(user, -DAY)).toEqual({ status: "open" });
	});

	it("off with the switch off, with no date, and buying makes one unless today's was made", async () => {
		const user = await newUser();
		vi.stubEnv("KINDLING_FREE_WEEKLY", undefined);
		expect(await week(user)).toEqual({ buyingMakesOne: true, status: "off" });

		stub.isPlus = true;
		await endAndRun(user);
		stub.isPlus = false;
		expect(await week(user)).toEqual({ buyingMakesOne: false, status: "off" });
	});

	it("never says a user on Plus has used theirs", async () => {
		const user = await newUser();
		await endAndRun(user);
		stub.isPlus = true;
		expect(await week(user)).toEqual({ status: "open" });
	});
});
