// @vitest-environment edge-runtime
/**
 * Failure modes: a question is offered after a heavy session or beside a follow-up; a
 * person ends up with two, or one that never goes; someone else's is shown or let go;
 * an event says which question, or anything at all about a crisis.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	runEvaluations,
	seedMetadata,
	seedSession,
} from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	noopJob,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

const posthog = vi.hoisted(() => ({ capture: vi.fn() }));
vi.mock("../posthog", () => ({ posthog }));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../rag", () => ragMock());
vi.mock("../revenuecat", () => revenuecatMock(false));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => ({ ok: true })),
}));
vi.mock("../jobs/profileStats", () => ({ updateAfterSession: noopJob() }));
vi.mock("../ai/reflectionAgent/trigger", () => ({
	onSessionComplete: noopJob(),
}));
// Account deletion's push teardown: the component isn't registered in tests.
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	profilePushDevices: async () => [],
	pushNotifications: { removeToken: async () => null },
}));

const NOW = Date.UTC(2026, 5, 10, 12);
/** The rule itself, not the constant that keeps it: 14 days, as the ticket has it. */
const FOURTEEN_DAYS_MS = 14 * 86_400_000;
const { keep, offer } = api.keptQuestions;

let user: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("KEPT_QUESTIONS_ENABLED", "true");
	posthog.capture.mockReset().mockResolvedValue(undefined);
	user = await asNewUser();
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.useRealTimers();
});

const add = (
	text: string,
	fields: Partial<Doc<"opening_questions">> = {}
): Promise<Id<"opening_questions">> =>
	user.root.run((ctx) =>
		ctx.db.insert("opening_questions", {
			active: true,
			comeBack: true,
			editedBy: "admin",
			text,
			updatedAt: NOW,
			...fields,
		})
	);

/** A reflection, ended as the app ends one, with its follow-up decision made. */
async function reflect(
	fields: Partial<Doc<"sessions">> = {},
	level: Doc<"sessions">["safeguardLevel"] = "none"
) {
	const sessionId = await seedSession(user.root, user.profileId, {
		confirmationState: "confirmed",
		safeguardLevel: level,
		state: "confirmed",
		...fields,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		safeguardLevel: level,
	});
	await user.t.mutation(api.sessions.completeSession, { sessionId });
	await runEvaluations(user.root);
	await user.root.mutation(internal.keptQuestions.offer.settle, { sessionId });
	return sessionId;
}
const offered = (sessionId: Id<"sessions">, who = user) =>
	who.t.query(offer.get, { sessionId });
const waiting = (who = user) => who.t.query(keep.get, {});
const rows = () =>
	user.root.run((ctx) => ctx.db.query("kept_questions").collect());
const events = () =>
	posthog.capture.mock.calls
		.map(([, { event, properties }]) => [event, properties])
		.filter(([event]) => event.startsWith("kept_question"));

describe("the offer", () => {
	it("comes once the end of a reflection settles that no follow-up opened, and keeps nothing by itself", async () => {
		await add("What has changed?");
		const sessionId = await seedSession(user.root, user.profileId, {
			confirmationState: "confirmed",
			safeguardLevel: "gentle",
			state: "confirmed",
		});
		await seedMetadata(user.root, sessionId, user.profileId);
		await user.t.mutation(api.sessions.completeSession, { sessionId });
		expect(await offered(sessionId)).toBeNull();
		await user.root.action(internal.followUps.startFollowUpWorkflow, {
			sessionId,
		});
		expect(await offered(sessionId)).toEqual({
			kept: false,
			remindable: true,
			remindBy: [],
			reminder: false,
			replaces: false,
			text: "What has changed?",
		});
		await user.t.mutation(offer.markShown, { sessionId });
		expect(await rows()).toEqual([]);
	});

	it("comes after one they left before its end, once that is closed for them", async () => {
		await add("What has changed?");
		const sessionId = await seedSession(user.root, user.profileId, {
			confirmationState: "confirmed",
			safeguardLevel: "none",
			state: "path_selected",
			updatedAt: NOW - 30 * 86_400_000,
		});
		await seedMetadata(user.root, sessionId, user.profileId);
		await user.root.mutation(internal.sessions.checkAbandoned, {});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect((await offered(sessionId))?.text).toBe("What has changed?");
	});

	it("doesn't say it replaces one they can no longer see", async () => {
		const old = await add("one");
		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		await user.root.run((ctx) =>
			ctx.db.patch("opening_questions", old, { active: false })
		);
		await add("two");
		const sessionId = await reflect();
		expect(await offered(sessionId)).toMatchObject({ replaces: false });
		await user.t.mutation(keep.keep, { sessionId });
		expect(await rows()).toHaveLength(1);
		expect(events().at(-1)).toEqual([
			"kept_question_kept",
			{ replaced: false },
		]);
	});

	it.each([
		["an elevated session", {}, "elevated"],
		["a crisis session", { escalationTriggered: true }, "crisis"],
		["one that escalated, then read as calm", { escalationTriggered: true }],
		["one that was flagged, then read as calm", { flagLoweredAt: NOW }],
		["one whose last words went unread", { wordsUnread: true }],
		["one nobody could read", { safeguardLevel: undefined }],
		["one that asked for a follow-up", { requiresFollowUp: true }],
		["one that opened a follow-up", { followUpWorkflowId: "wf_1" }],
		["a Talk", { entryType: "talk" }],
	] as [
		string,
		Partial<Doc<"sessions">>,
		Doc<"sessions">["safeguardLevel"]?,
	][])("never comes after %s, nor any event", async (_, fields, level) => {
		await add("What has changed?");
		const sessionId = await reflect(fields, level);
		// Even one picked before the session turned out so.
		await user.root.run(async (ctx) => {
			const question = await ctx.db.query("opening_questions").first();
			await ctx.db.patch("sessions", sessionId, {
				comeBackQuestionId: question?._id,
			});
		});
		expect(await offered(sessionId)).toBeNull();
		await user.t.mutation(offer.markShown, { sessionId });
		await user.t.mutation(keep.keep, { sessionId });
		expect(await rows()).toEqual([]);
		expect(events()).toEqual([]);
	});

	it("asks only a question that is on and for coming back to, and Reflect never picks one of those", async () => {
		await add("off", { active: false });
		await add("ordinary", { comeBack: undefined });
		expect(await offered(await reflect())).toBeNull();
		await add("come back");
		expect((await offered(await reflect()))?.text).toBe("come back");
		const picked = await user.t.query(api.openingQuestions.pick.waiting, {
			now: NOW,
			timeOfDay: "morning",
		});
		expect(picked.map((q) => q.text)).toEqual(["ordinary"]);
	});

	it("isn't the one already waiting, nor the one just answered", async () => {
		await add("one");
		await add("two");
		const first = await reflect();
		await user.t.mutation(keep.keep, { sessionId: first });
		const kept = (await waiting())?.text;
		const next = await offered(await reflect());
		expect(next).toMatchObject({ kept: false, replaces: true });
		expect(next?.text).not.toBe(kept);
		const answered = await reflect({
			opening: { kind: "question", source: "kept", text: next?.text ?? "" },
		});
		expect(await offered(answered)).toBeNull();
	});
});

describe("the kept question", () => {
	const keepOne = async () => {
		await add("What has changed?");
		const sessionId = await reflect();
		await user.t.mutation(keep.keep, { sessionId });
		return sessionId;
	};
	const send = async (ref: string) => {
		const sessionId = await user.t.mutation(api.sessions.initiate, {
			entryType: "open_prompt",
			opening: { kind: "question", ref, source: "kept", text: "?" },
		});
		expect(await rows()).toHaveLength(1);
		await user.t.mutation(api.sessions.submitInput, {
			freezeOccurred: false,
			rawInput: "long day",
			sessionId,
		});
	};

	it("is one a person: keeping another takes its place, and the old one's end leaves it", async () => {
		await keepOne();
		const [old] = await rows();
		await add("Another?");
		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		expect((await waiting())?.text).toBe("Another?");
		expect(await rows()).toHaveLength(1);
		await user.root.mutation(internal.keptQuestions.keep.lapse, {
			keptId: old._id,
		});
		await user.t.mutation(keep.letGo, { keptId: old._id });
		expect((await waiting())?.text).toBe("Another?");
		expect(events().filter(([e]) => e === "kept_question_kept")).toEqual([
			["kept_question_kept", { replaced: false }],
			["kept_question_kept", { replaced: true }],
		]);
	});

	it("is gone once the reflection it opened is sent, and not before", async () => {
		await keepOne();
		await send((await rows())[0]._id);
		expect(await rows()).toEqual([]);
	});

	it("lapses after 14 days", async () => {
		await keepOne();
		const lapse = await user.root.run(async (ctx) =>
			(await ctx.db.system.query("_scheduled_functions").collect()).find((j) =>
				j.name.includes("lapse")
			)
		);
		expect(lapse?.scheduledTime).toBe(NOW + FOURTEEN_DAYS_MS);
		await user.root.mutation(
			internal.keptQuestions.keep.lapse,
			lapse?.args[0] as { keptId: Id<"kept_questions"> }
		);
		expect(await waiting()).toBeNull();
		expect(await rows()).toEqual([]);
		expect(events().at(-1)).toEqual(["kept_question_lapsed", {}]);
	});

	it("is nobody else's to see, keep, let go or spend", async () => {
		const kofi = await asNewUser(2, user.root);
		const sessionId = await keepOne();
		const [{ _id: keptId }] = await rows();
		expect(await waiting(kofi)).toBeNull();
		expect(await offered(sessionId, kofi)).toBeNull();
		await kofi.t.mutation(keep.keep, { sessionId });
		await kofi.t.mutation(keep.letGo, { keptId });
		const theirs = await kofi.t.mutation(api.sessions.initiate, {
			entryType: "open_prompt",
			opening: { kind: "question", ref: keptId, source: "kept", text: "?" },
		});
		await kofi.t.mutation(api.sessions.submitInput, {
			freezeOccurred: false,
			rawInput: "long day",
			sessionId: theirs,
		});
		// One of this person's own calls, sent once the phone is someone else's.
		await user.t.mutation(keep.letGo, { clerkUserId: "someone", keptId });
		expect(await rows()).toHaveLength(1);
	});

	it("stops showing when staff switch its question off, or the switch goes off", async () => {
		const sessionId = await keepOne();
		vi.stubEnv("KEPT_QUESTIONS_ENABLED", undefined);
		expect(await waiting()).toBeNull();
		expect(await offered(sessionId)).toBeNull();
		vi.stubEnv("KEPT_QUESTIONS_ENABLED", "true");
		expect(await waiting()).not.toBeNull();
		await user.root.run(async (ctx) => {
			const [{ questionId }] = await ctx.db.query("kept_questions").collect();
			await ctx.db.patch("opening_questions", questionId, { active: false });
		});
		expect(await waiting()).toBeNull();
	});

	it("offers and keeps nothing while the switch is off", async () => {
		vi.stubEnv("KEPT_QUESTIONS_ENABLED", undefined);
		const sessionId = await keepOne();
		expect(await rows()).toEqual([]);
		vi.stubEnv("KEPT_QUESTIONS_ENABLED", "true");
		expect(await offered(sessionId)).toBeNull();
	});

	it.each(["a data wipe", "account deletion"])(
		"goes with %s even when its session is already gone",
		async (how) => {
			const sessionId = await keepOne();
			await user.root.run((ctx) => ctx.db.delete("sessions", sessionId));
			expect(await rows()).toHaveLength(1);
			if (how === "a data wipe") {
				await user.root.mutation(internal.jobs.dataWipe.wipe, {
					emotionalProfileId: user.profileId,
				});
			} else {
				await user.root.run((ctx) =>
					ctx.db.patch("users", user.userId, { accountStatus: "purging" })
				);
				await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
					userId: user.userId,
				});
				// Short of the 14 days: its own lapse would hide a job that left it.
				vi.setSystemTime(NOW + 1000);
			}
			await user.root.finishInProgressScheduledFunctions();
			expect(await rows()).toEqual([]);
		}
	);

	it("goes with the session it came from, a data wipe and the account", async () => {
		const sessionId = await keepOne();
		const { purgeSessions } = await import("../lib/sessionCascade");
		await user.root.run(async (ctx) => {
			const session = await ctx.db.get("sessions", sessionId);
			await purgeSessions(ctx, user.profileId, session ? [session] : []);
		});
		expect(await rows()).toEqual([]);

		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		expect(await rows()).toHaveLength(1);
		await user.root.mutation(internal.jobs.dataWipe.wipe, {
			emotionalProfileId: user.profileId,
		});
		expect(await rows()).toEqual([]);

		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		expect(await rows()).toHaveLength(1);
		await user.root.run((ctx) =>
			ctx.db.patch("users", user.userId, { accountStatus: "purging" })
		);
		await user.root.mutation(internal.jobs.accountDeletion.purgeUser, {
			userId: user.userId,
		});
		await user.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await rows()).toEqual([]);
	});
});

describe("after a hard session", () => {
	const HOUR_MS = 3_600_000;
	const later = (ms: number) => vi.setSystemTime(Date.now() + ms);
	const escalate = () =>
		user.root.run((ctx) =>
			ctx.db.insert("escalation_events", {
				actionTaken: "resources_shown",
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				resourcesPresented: [],
				reviewedByHuman: false,
				triggerConfidence: 1,
				triggerEvidence: "",
				triggerType: "crisis_keywords",
			})
		);

	it("the kept question waits, through one nobody read, and comes back after a calmer one", async () => {
		await add("What has changed?");
		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		later(HOUR_MS);
		await reflect({}, "elevated");
		expect(await waiting()).toBeNull();
		later(HOUR_MS);
		await seedSession(user.root, user.profileId, { state: "initiated" });
		expect(await waiting()).toBeNull();
		expect(await rows()).toHaveLength(1);
		later(HOUR_MS);
		await reflect();
		expect((await waiting())?.text).toBe("What has changed?");
	});

	const keepOneThen = async (session: Partial<Doc<"sessions">>) => {
		await add("What has changed?");
		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		later(HOUR_MS);
		await seedSession(user.root, user.profileId, session);
	};
	const peak = {
		level: "crisis" as const,
		triggerConfidence: 1,
		triggerEvidence: "",
		triggerType: "explicit_crisis_language" as const,
	};

	it("a talk counts from what was heard live, but not from earlier sessions", async () => {
		await keepOneThen({
			entryType: "talk",
			state: "initiated",
			talkSafety: { ...peak, fromHistory: true },
		});
		expect(await waiting()).not.toBeNull();
		later(HOUR_MS);
		await seedSession(user.root, user.profileId, {
			entryType: "talk",
			state: "initiated",
			talkSafety: peak,
		});
		expect(await waiting()).toBeNull();
	});

	it("a session whose last words went unread doesn't end it", async () => {
		await keepOneThen({ safeguardLevel: "elevated", state: "completed" });
		later(HOUR_MS);
		await reflect({ wordsUnread: true });
		expect(await waiting()).toBeNull();
	});

	it("a calm session within 72 hours offers nothing, and shows no kept question", async () => {
		await add("one");
		await add("two");
		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		const before = await reflect();
		expect(await offered(before)).not.toBeNull();
		await escalate();
		later(HOUR_MS);
		const sessionId = await reflect();
		for (const id of [before, sessionId]) {
			expect(await offered(id)).toBeNull();
			await user.t.mutation(offer.markShown, { sessionId: id });
			await user.t.mutation(keep.keep, { sessionId: id });
		}
		expect(await waiting()).toBeNull();
		expect(events()).toEqual([["kept_question_kept", { replaced: false }]]);
		later(72 * HOUR_MS);
		expect(await waiting()).not.toBeNull();
		expect(await offered(await reflect())).not.toBeNull();
	});
});

describe("the events", () => {
	it("count each step once, and say nothing of the question or the session", async () => {
		await add("What has changed?");
		const sessionId = await reflect();
		await user.t.mutation(offer.markShown, { sessionId });
		await user.t.mutation(offer.markShown, { sessionId });
		await user.t.mutation(keep.keep, { sessionId });
		await user.t.mutation(keep.keep, { sessionId });
		const [{ _id: keptId }] = await rows();
		await user.t.mutation(keep.letGo, { keptId });
		await user.t.mutation(keep.letGo, { keptId });
		expect(events()).toEqual([
			["kept_question_offered", {}],
			["kept_question_kept", { replaced: false }],
			["kept_question_let_go", {}],
		]);
	});

	type Mirror = Pick<
		Doc<"sessions">,
		"escalationTriggered" | "safeguardLevel" | "wordsUnread"
	>;
	const calm: Mirror = { safeguardLevel: "none" };

	/** Keeps a question and answers it in a new reflection, up to its last mirror. */
	const answerIt = async (
		mirrors: Mirror[],
		beforeSend?: (keptId: Id<"kept_questions">) => Promise<unknown>
	) => {
		await add("What has changed?");
		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		const [{ _id: keptId }] = await rows();
		const sessionId = await user.t.mutation(api.sessions.initiate, {
			entryType: "open_prompt",
			opening: { kind: "question", ref: keptId, source: "kept", text: "?" },
		});
		await beforeSend?.(keptId);
		await user.t.mutation(api.sessions.submitInput, {
			freezeOccurred: false,
			rawInput: "long day",
			sessionId,
		});
		await seedMetadata(user.root, sessionId, user.profileId);
		for (const [turn, mirror] of mirrors.entries()) {
			if (turn > 0) {
				await user.t.mutation(api.sessionTurns.submitFeedback, {
					sessionId,
					userFeedback: turn % 2 ? "say_more" : "not_quite",
					userInput: "and more",
				});
			}
			await user.root.mutation(internal.sessions.deliverMirror, {
				mirrorModelVersion: "test",
				mirrorText: "You had a long day.",
				sessionId,
				toneUsed: "gentle",
				...mirror,
			});
		}
		return sessionId;
	};
	const finish = async (sessionId: Id<"sessions">) => {
		await user.t.mutation(api.sessions.confirmMirror, {
			confirmationState: "confirmed",
			sessionId,
		});
		await user.t.mutation(api.sessions.completeSession, { sessionId });
	};
	const answered = () =>
		events().filter(([event]) => event === "kept_question_answered");
	const ONCE = [["kept_question_answered", {}]];

	it("count an answer once, as its reflection closes, however often it was refined", async () => {
		const sessionId = await answerIt([calm, calm, calm]);
		expect(answered()).toEqual([]);
		await finish(sessionId);
		expect(answered()).toEqual(ONCE);
	});

	it.each(["mirror_delivered", "path_selected"] as const)(
		"count an answer they left at %s, once that is closed for them",
		async (state) => {
			const sessionId = await answerIt([calm]);
			await user.root.run((ctx) =>
				ctx.db.patch("sessions", sessionId, { state, updatedAt: 0 })
			);
			await user.root.mutation(internal.sessions.checkAbandoned, {});
			await user.root.mutation(internal.sessions.checkAbandoned, {});
			expect(answered()).toEqual(ONCE);
		}
	);

	it("count an answer they walked away from, unless its last words had no mirror yet", async () => {
		const sessionId = await answerIt([calm]);
		await user.t.mutation(api.sessions.abandon, { sessionId });
		expect(answered()).toEqual(ONCE);
		const waitingFor = await answerIt([calm]);
		await user.t.mutation(api.sessionTurns.submitFeedback, {
			sessionId: waitingFor,
			userFeedback: "say_more",
			userInput: "and more",
		});
		await user.t.mutation(api.sessions.abandon, { sessionId: waitingFor });
		expect(answered()).toEqual(ONCE);
	});

	it.each([
		["in a crisis session", [{ safeguardLevel: "crisis" }]],
		["that turned to a crisis later", [calm, { safeguardLevel: "crisis" }]],
		["in a session lowered since", [{ safeguardLevel: "elevated" }, calm]],
		[
			"in one that escalated",
			[{ escalationTriggered: true, safeguardLevel: "none" }, calm],
		],
		["nobody could read", [{}]],
		["whose last words went unread", [calm, { wordsUnread: true }]],
	] as [string, Mirror[]][])("count no answer %s", async (_, mirrors) => {
		await finish(await answerIt(mirrors));
		expect(answered()).toEqual([]);
	});

	it("count no answer to a question that was gone by the time they sent", async () => {
		await finish(
			await answerIt([calm], (keptId) =>
				user.t.mutation(keep.letGo, { keptId })
			)
		);
		expect(answered()).toEqual([]);
	});

	it("carry nothing that isn't on the list", async () => {
		const { captureKeptQuestion } = await import("./analytics");
		const sent = { replaced: true, text: "What has changed?" };
		await user.root.run((ctx) =>
			captureKeptQuestion(
				ctx as never,
				"kept_question_kept",
				user.profileId,
				sent
			)
		);
		expect(events()).toEqual([["kept_question_kept", { replaced: true }]]);
	});

	it("never cost them the question when one can't be sent", async () => {
		posthog.capture.mockRejectedValue(new Error("down"));
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		await add("What has changed?");
		await user.t.mutation(keep.keep, { sessionId: await reflect() });
		expect(await rows()).toHaveLength(1);
	});
});
