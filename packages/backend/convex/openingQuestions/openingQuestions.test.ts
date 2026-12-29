// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { OPENING_QUESTION_MAX_CHARS } from "../lib/shared";
import { asAdmin, asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { FIRST_SET } from "./firstSet";

vi.mock("../lib/aggregates", () => aggregatesMock());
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
});
