// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { OPENING_QUESTION_MAX_CHARS } from "../lib/shared";
import { seedSession } from "../test/fixtures.helpers";
import {
	asAdmin,
	asNewUser,
	makeIdentity,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { COME_BACK_SET } from "./comeBackSet";
import { FIRST_SET } from "./firstSet";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../rag", () => ragMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => ({ ok: true })),
}));
// Account deletion's push teardown: the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const NOW = Date.UTC(2026, 5, 10, 12);
const HOUR_MS = 3_600_000;
/** The rule itself, not the constant that keeps it: 14 days, as the ticket has it. */
const FOURTEEN_DAYS_MS = 14 * 24 * HOUR_MS;
const FORBIDDEN = /forbidden|Admin role required/;
const NOT_AUTHENTICATED = /not_authenticated|Not authenticated/;
const TOO_LONG = /at most 120 characters/;
const NO_WORDS = /needs its words/;
const NAMES_IT =
	/\b(loss|los[et]|gone|grie\w*|miss\w*|die|died|dying|death|health\w*|ill\w*|sick\w*|body|pain|identity|who you are|yourself|belong)\b/i;
const COME_BACK_ALREADY = /to come back to already/;
const NO_TOPIC = /no time of day or topic/;
const HERE_ALREADY = /questions here already/;

type Fields = Partial<
	Pick<Doc<"opening_questions">, "active" | "text" | "timeOfDay" | "topic">
>;

let user: SeededUser;
let admin: ReturnType<typeof asAdmin>;

beforeEach(async () => {
	vi.useFakeTimers({ now: NOW });
	user = await asNewUser();
	admin = asAdmin(9, user.root);
});
afterEach(() => {
	vi.useRealTimers();
});

const add = (fields: Fields = {}): Promise<Id<"opening_questions">> =>
	user.root.run((ctx) =>
		ctx.db.insert("opening_questions", {
			active: true,
			editedBy: "admin",
			text: "What stands out?",
			updatedAt: NOW,
			...fields,
		})
	);
const waiting = async (
	timeOfDay: "morning" | "afternoon" | "evening" = "morning",
	who = user
) =>
	(
		await who.t.query(api.openingQuestions.pick.waiting, {
			now: Date.now(),
			timeOfDay,
		})
	).map((q) => q.text);
const show = (questionId: Id<"opening_questions">, who = user) =>
	who.t.mutation(api.openingQuestions.pick.markShown, { questionId });
const views = () =>
	user.root.run((ctx) => ctx.db.query("opening_question_views").collect());

describe("the pick", () => {
	it("follows the time of day, and leaves out one that is off or has a topic", async () => {
		await add({ text: "any time" });
		await add({ text: "morning", timeOfDay: "morning" });
		await add({ text: "evening", timeOfDay: "evening" });
		await add({ active: false, text: "off" });
		await add({ text: "work", topic: "work" });
		await add({ text: "loss", timeOfDay: "morning", topic: "a_loss" });
		expect((await waiting("morning")).sort()).toEqual(["any time", "morning"]);
		expect((await waiting("evening")).sort()).toEqual(["any time", "evening"]);
		expect(await waiting("afternoon")).toEqual(["any time"]);
	});

	it("doesn't repeat one shown in the last 14 days, then may", async () => {
		const questionId = await add({ text: "one" });
		await add({ text: "two" });
		await show(questionId);
		expect(await waiting()).toEqual(["two"]);
		vi.setSystemTime(NOW + FOURTEEN_DAYS_MS - HOUR_MS);
		expect(await waiting()).toEqual(["two"]);
		vi.setSystemTime(NOW + FOURTEEN_DAYS_MS + HOUR_MS);
		expect((await waiting()).sort()).toEqual(["one", "two"]);
	});

	it("gives each person an order of their own, the same at every look", async () => {
		const kofi = await asNewUser(2, user.root);
		for (const text of ["a", "b", "c", "d", "e"]) {
			await add({ text });
		}
		const mine = await waiting();
		expect(await waiting()).toEqual(mine);
		const theirs = await waiting("morning", kofi);
		expect(theirs).not.toEqual(mine);
		expect([...theirs].sort()).toEqual([...mine].sort());
	});

	it("counts from the last time it was shown, and only for who saw it", async () => {
		const kofi = await asNewUser(2, user.root);
		const questionId = await add();
		await show(questionId);
		vi.setSystemTime(NOW + FOURTEEN_DAYS_MS - HOUR_MS);
		await show(questionId);
		vi.setSystemTime(NOW + FOURTEEN_DAYS_MS + HOUR_MS);
		expect(await waiting()).toEqual([]);
		expect(await waiting("morning", kofi)).toEqual(["What stands out?"]);
	});

	it("isn't fooled by a phone whose clock runs ahead", async () => {
		await show(await add());
		const ahead = await user.t.query(api.openingQuestions.pick.waiting, {
			now: NOW + 2 * FOURTEEN_DAYS_MS,
			timeOfDay: "morning",
		});
		expect(ahead).toEqual([]);
	});

	it("keeps no record of a view that no longer holds a question back", async () => {
		await show(await add({ text: "old" }));
		vi.setSystemTime(NOW + FOURTEEN_DAYS_MS + HOUR_MS);
		const recent = await add({ text: "new" });
		await show(recent);
		expect((await views()).map((v) => v.questionId)).toEqual([recent]);
	});

	it("needs someone signed in", async () => {
		const questionId = await add();
		await expect(
			user.root.query(api.openingQuestions.pick.waiting, {
				timeOfDay: "morning",
			})
		).rejects.toThrow(NOT_AUTHENTICATED);
		await expect(
			user.root.mutation(api.openingQuestions.pick.markShown, { questionId })
		).rejects.toThrow(NOT_AUTHENTICATED);
	});
});

describe("a first reflection", () => {
	type WeighingOn = Doc<"intake_responses">["weighingOn"];
	const ORDINARY = "Which moment stands out?";
	/** What Reflect opens with, on an app that says who is asking. */
	const asked = async (who = user, n = 1) => {
		const [next] = await who.t.query(api.openingQuestions.pick.waiting, {
			clerkUserId: makeIdentity(n).subject,
			now: Date.now(),
			timeOfDay: "morning",
		});
		return next;
	};
	const onboard = (weighingOn: WeighingOn, who = user) =>
		who.t.mutation(api.intake.v2.complete, {
			displayName: "Wren",
			...(weighingOn ? { weighingOn } : {}),
		});
	const setMemory = (personalMemoryEnabled: boolean) =>
		user.t.mutation(api.preferences.update, { personalMemoryEnabled });
	const addTopics = async (
		...topics: NonNullable<Doc<"opening_questions">["topic"]>[]
	) => {
		for (const topic of topics) {
			await add({ text: topic, topic });
		}
	};

	beforeEach(async () => {
		await add({ text: ORDINARY });
	});

	it("opens with the topic's question as soon as onboarding is saved, and ordinary ones follow", async () => {
		await addTopics("work", "money");
		await add({ text: "other work", topic: "work" });
		expect((await asked()).text).toBe(ORDINARY);
		await onboard(["work"]);
		const list = await user.t.query(api.openingQuestions.pick.waiting, {
			clerkUserId: makeIdentity().subject,
			timeOfDay: "morning",
		});
		expect(["work", "other work"]).toContain(list[0].text);
		expect(list.slice(1).map((q) => q.text)).toEqual([ORDINARY]);
		// The topic itself never goes with it.
		expect(Object.keys(list[0]).sort()).toEqual(["questionId", "text"]);
	});

	it("follows the time of day", async () => {
		await add({ text: "tonight", timeOfDay: "evening", topic: "work" });
		await onboard(["work"]);
		expect((await asked()).text).toBe(ORDINARY);
	});

	it.each<[string, WeighingOn, string]>([
		["a loss, beside others", ["work", "money", "a_loss"], "a_loss"],
		["health, beside others", ["family", "health"], "health"],
		["identity, beside others", ["work", "identity"], "identity"],
		["the one they said first", ["money", "work"], "money"],
		["the next one with a question", ["purpose", "work"], "work"],
		["prefer not to say", ["prefer_not_to_say"], ORDINARY],
		["can't name it yet", ["cant_name_yet"], ORDINARY],
		["can't name it, beside a topic", ["work", "cant_name_yet"], ORDINARY],
		["can't name it, beside a loss", ["cant_name_yet", "a_loss"], "a_loss"],
		["can't name it, beside health", ["health", "cant_name_yet"], "health"],
		[
			"can't name it, beside identity and work",
			["work", "cant_name_yet", "identity"],
			"identity",
		],
		[
			"prefer not to say, beside a loss",
			["a_loss", "prefer_not_to_say"],
			ORDINARY,
		],
		[
			"prefer not to say, beside can't name it and health",
			["health", "cant_name_yet", "prefer_not_to_say"],
			ORDINARY,
		],
		["no answer", undefined, ORDINARY],
	])("is picked for %s", async (_, weighingOn, text) => {
		await addTopics("work", "money", "family", "a_loss", "health", "identity");
		await onboard(weighingOn);
		expect((await asked()).text).toBe(text);
	});

	it.each(["a_loss", "health", "identity"] as const)(
		"never steps around %s to another topic when it has no question on",
		async (topic) => {
			await addTopics("work");
			await add({ active: false, text: "off", topic });
			await onboard(["work", topic]);
			expect((await asked()).text).toBe(ORDINARY);
		}
	);

	it("never names a loss, health or identity in the first set", () => {
		const gentle = FIRST_SET.filter(({ topic }) =>
			["a_loss", "health", "identity"].includes(topic ?? "")
		);
		expect(new Set(gentle.map((q) => q.topic)).size).toBe(3);
		expect(gentle.filter((q) => NAMES_IT.test(q.text))).toEqual([]);
	});

	it("uses no topic with personal memory off, nor one from before it came back on", async () => {
		await addTopics("work");
		await onboard(["work"]);
		expect((await asked()).text).toBe("work");
		await setMemory(false);
		expect((await asked()).text).toBe(ORDINARY);
		vi.setSystemTime(NOW + HOUR_MS);
		await setMemory(true);
		expect((await asked()).text).toBe(ORDINARY);
	});

	it("asks one topic question, never a second after it was seen or swapped away", async () => {
		await addTopics("work");
		await add({ text: "work", topic: "work" });
		await onboard(["work"]);
		const first = await asked();
		expect(first.text).toBe("work");
		await show(first.questionId);
		expect((await asked()).text).toBe(ORDINARY);
	});

	it("still counts as their one after staff take its topic off", async () => {
		await addTopics("work", "money");
		await onboard(["work", "money"]);
		const { questionId, text } = await asked();
		await show(questionId);
		await admin.mutation(api.admin.openingQuestions.save, {
			active: true,
			questionId,
			text,
		});
		expect((await asked()).text).toBe(ORDINARY);
		vi.setSystemTime(NOW + 2 * FOURTEEN_DAYS_MS);
		await show(await add({ text: "another" }));
		expect((await views()).map((v) => v.questionId)).toContain(questionId);
	});

	it("isn't used up by an ordinary question that staff gave a topic later", async () => {
		await addTopics("work");
		await onboard(["work"]);
		const seen = await add({ text: "seen" });
		await show(seen);
		await admin.mutation(api.admin.openingQuestions.save, {
			active: true,
			questionId: seen,
			text: "seen",
			topic: "work",
		});
		expect((await asked()).text).toBe("work");
	});

	it("never comes back once swapped away, and its view goes once a reflection completes", async () => {
		await addTopics("work", "money");
		await onboard(["work", "money"]);
		await show((await asked()).questionId);
		vi.setSystemTime(NOW + 2 * FOURTEEN_DAYS_MS);
		expect((await asked()).text).toBe(ORDINARY);
		await show((await asked()).questionId);
		vi.setSystemTime(NOW + 4 * FOURTEEN_DAYS_MS);
		expect((await asked()).text).toBe(ORDINARY);
		await user.root.run((ctx) =>
			ctx.db.patch("emotional_profiles", user.profileId, { sessionCount: 1 })
		);
		const { questionId } = await asked();
		await show(questionId);
		expect((await views()).map((v) => v.questionId)).toEqual([questionId]);
	});

	it("never comes back once a reflection they left is deleted", async () => {
		await addTopics("work");
		await onboard(["work"]);
		await show((await asked()).questionId);
		const sessionId = await seedSession(user.root, user.profileId, {
			rawInputLength: 9,
			state: "abandoned",
		});
		vi.setSystemTime(NOW + 2 * FOURTEEN_DAYS_MS);
		await show((await asked()).questionId);
		const { purgeSessions } = await import("../lib/sessionCascade");
		await user.root.run(async (ctx) => {
			const session = await ctx.db.get("sessions", sessionId);
			await purgeSessions(ctx, user.profileId, session ? [session] : []);
			expect(await ctx.db.query("sessions").collect()).toEqual([]);
		});
		vi.setSystemTime(NOW + 4 * FOURTEEN_DAYS_MS);
		expect((await asked()).text).toBe(ORDINARY);
	});

	it.each<[string, Partial<Doc<"sessions">>, string]>([
		["one that never got their words", { state: "abandoned" }, "work"],
		["one they left", { rawInputLength: 9, state: "abandoned" }, ORDINARY],
		[
			"a crisis",
			{
				rawInputLength: 9,
				safeguardLevel: "crisis",
				state: "mirror_delivered",
			},
			ORDINARY,
		],
		["one that failed", { rawInputLength: 9, state: "error" }, ORDINARY],
	])("after %s", async (_, session, text) => {
		await addTopics("work");
		await onboard(["work"]);
		await seedSession(user.root, user.profileId, session);
		expect((await asked()).text).toBe(text);
	});

	it("isn't a first one again once their sessions are deleted", async () => {
		await addTopics("work");
		await onboard(["work"]);
		const sessionId = await seedSession(user.root, user.profileId, {
			rawInputLength: 9,
		});
		const { purgeSessions } = await import("../lib/sessionCascade");
		await user.root.run(async (ctx) => {
			await ctx.db.patch("emotional_profiles", user.profileId, {
				sessionCount: 1,
			});
			const session = await ctx.db.get("sessions", sessionId);
			await purgeSessions(ctx, user.profileId, session ? [session] : []);
			expect(await ctx.db.query("sessions").collect()).toEqual([]);
		});
		expect((await asked()).text).toBe(ORDINARY);
	});

	it("still comes to someone who onboarded long ago and never reflected", async () => {
		await addTopics("work");
		await onboard(["work"]);
		vi.setSystemTime(NOW + 20 * FOURTEEN_DAYS_MS);
		expect((await asked()).text).toBe("work");
	});

	it("sends an app that doesn't say who is asking no topic question", async () => {
		await addTopics("work");
		await onboard(["work"]);
		expect(await waiting()).toEqual([ORDINARY]);
	});

	it("answers only the account that asks, whoever the phone still thinks it is", async () => {
		const kofi = await asNewUser(2, user.root);
		await addTopics("work");
		await onboard(["work"]);
		await onboard(undefined, kofi);
		expect((await asked(kofi, 2)).text).toBe(ORDINARY);
		expect(await asked(user, 2)).toBeUndefined();
	});

	it("isn't used up by the account before, whose view of it arrives late", async () => {
		await addTopics("work");
		await onboard(["work"]);
		const { questionId } = await asked();
		const sentAs = (n: number) =>
			user.t.mutation(api.openingQuestions.pick.markShown, {
				clerkUserId: makeIdentity(n).subject,
				questionId,
			});
		await sentAs(2);
		expect((await asked()).text).toBe("work");
		await sentAs(1);
		expect((await asked()).text).toBe(ORDINARY);
	});
});

describe("erasure", () => {
	it("a data wipe removes what they were shown, and nobody else's", async () => {
		const kofi = await asNewUser(2, user.root);
		const questionId = await add();
		await show(questionId);
		await show(questionId, kofi);
		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		expect((await views()).map((v) => v.emotionalProfileId)).toEqual([
			kofi.profileId,
		]);
	});

	it("account deletion removes it, through the real purge", async () => {
		await show(await add());
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);
		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await views()).toEqual([]);
	});
});

describe("the admin page", () => {
	const fields = { active: true, text: "What stands out?" };

	it("is for admins only", async () => {
		const questionId = await add();
		const { openingQuestions } = api.admin;
		await expect(user.t.query(openingQuestions.list, {})).rejects.toThrow(
			FORBIDDEN
		);
		for (const refused of [
			user.t.mutation(openingQuestions.create, fields),
			user.t.mutation(openingQuestions.save, { ...fields, questionId }),
			user.t.mutation(openingQuestions.setActive, {
				active: false,
				questionId,
			}),
			user.t.mutation(openingQuestions.loadFirstSet, {}),
			user.t.mutation(openingQuestions.loadComeBackSet, {}),
		]) {
			await expect(refused).rejects.toThrow(FORBIDDEN);
		}
	});

	it("takes a question of 1 to 120 characters, counted as a person would", async () => {
		const { create, list } = api.admin.openingQuestions;
		const full = "🌧".repeat(OPENING_QUESTION_MAX_CHARS);
		await admin.mutation(create, { active: true, text: `  ${full} ` });
		await expect(
			admin.mutation(create, { active: true, text: `${full}?` })
		).rejects.toThrow(TOO_LONG);
		await expect(
			admin.mutation(create, { active: true, text: " \n " })
		).rejects.toThrow(NO_WORDS);
		expect((await admin.query(list, {})).map((q) => q.text)).toEqual([full]);
	});

	it("clears a topic and a time when an edit leaves them out", async () => {
		const questionId = await add({ timeOfDay: "evening", topic: "work" });
		await admin.mutation(api.admin.openingQuestions.save, {
			...fields,
			questionId,
		});
		expect(await waiting("morning")).toEqual(["What stands out?"]);
	});

	it("never changes what a past reflection shows", async () => {
		const questionId = await add({ text: "What stands out?" });
		const opening = {
			kind: "question",
			ref: questionId,
			source: "picked",
			text: "What stands out?",
		} as const;
		const sessionId = await user.t.mutation(api.sessions.initiate, {
			entryType: "open_prompt",
			opening,
		});
		await admin.mutation(api.admin.openingQuestions.save, {
			active: false,
			questionId,
			text: "Something else?",
		});
		const session = await user.t.query(api.sessions.getById, { sessionId });
		expect(session.opening).toEqual(opening);
		expect(await waiting()).toEqual([]);
	});

	it("adds the first set once, switched off, so nobody is asked one yet", async () => {
		const { list, loadFirstSet } = api.admin.openingQuestions;
		await admin.mutation(loadFirstSet, {});
		const loaded = await admin.query(list, {});
		expect(loaded.map((q) => q.text)).toEqual(FIRST_SET.map((q) => q.text));
		expect(loaded.some((q) => q.active)).toBe(false);
		expect(await waiting()).toEqual([]);
		await expect(admin.mutation(loadFirstSet, {})).rejects.toThrow(
			HERE_ALREADY
		);
	});

	it("adds the set to come back to once, switched off, in either order with the first set", async () => {
		const { list, loadComeBackSet, loadFirstSet } = api.admin.openingQuestions;
		await admin.mutation(loadComeBackSet, {});
		await expect(admin.mutation(loadComeBackSet, {})).rejects.toThrow(
			COME_BACK_ALREADY
		);
		await admin.mutation(loadFirstSet, {});
		const loaded = await admin.query(list, {});
		expect(loaded.some((q) => q.active)).toBe(false);
		expect(loaded.filter((q) => q.comeBack).map((q) => q.text)).toEqual(
			COME_BACK_SET
		);
	});

	it("marks one for coming back to, and keeps the mark through an edit that doesn't say", async () => {
		const { list, save } = api.admin.openingQuestions;
		const questionId = await add();
		await admin.mutation(save, { ...fields, comeBack: true, questionId });
		await admin.mutation(save, { ...fields, questionId });
		expect(await waiting()).toEqual([]);
		await expect(
			admin.mutation(save, { ...fields, questionId, topic: "work" })
		).rejects.toThrow(NO_TOPIC);
		await admin.mutation(save, { ...fields, comeBack: false, questionId });
		expect((await admin.query(list, {}))[0].comeBack).toBeUndefined();
		expect(await waiting()).toEqual(["What stands out?"]);
	});
});
