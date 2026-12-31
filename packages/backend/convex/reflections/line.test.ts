// @vitest-environment edge-runtime
/**
 * Failure modes: a line is shown in or after a heavy session, or in one nobody could read;
 * one that isn't a real person's, isn't close, is their own, or was reported, hidden,
 * deleted or left behind by someone who has gone; the screen it opens doesn't have it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { UNREAD_VERSION } from "../lib/understandingVocab";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { must } from "../test/must.helpers";

const plus = vi.hoisted(() => ({ on: false }));
vi.mock("../posthog", () => ({ posthog: { capture: vi.fn() } }));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../rag", () => ragMock());
vi.mock("../revenuecat", () => revenuecatMock(() => plus.on));
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(() => ({ ok: true })),
}));
vi.mock("../lib/pushNotifications", async (orig) => ({
	...(await orig<typeof import("../lib/pushNotifications")>()),
	forgetPreviewCredentials: async () => null,
}));

const NOW = Date.UTC(2026, 5, 10, 12);
const HOUR_MS = 3_600_000;
const TEXT = "I keep saying I'm fine and hoping someone hears it.";

let reader: SeededUser;
let sharer: SeededUser;

beforeEach(async () => {
	vi.useFakeTimers({ now: NOW });
	vi.stubEnv("PEER_LINE_ENABLED", "true");
	vi.stubEnv("REFLECTION_AUTHOR_KEY", "test-author-key");
	vi.spyOn(console, "error").mockImplementation(() => undefined);
	plus.on = false;
	reader = await asNewUser(1);
	sharer = await asNewUser(2, reader.root);
});
afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

type Session = Partial<Doc<"sessions">>;
type Feels = Partial<Doc<"emotional_metadata">>;

/** A "Say more" they answered in words. */
const addWords = (sessionId: Id<"sessions">) =>
	reader.root.run((ctx) =>
		ctx.db.insert("session_turns", {
			createdAt: NOW,
			modelVersion: "",
			revisedMirrorText: "You sound worn down.",
			sessionId,
			turnNumber: 1,
			userFeedback: "say_more",
			userInput: "and I never say so",
		})
	);

/** Shared the way the end of a session shares one. */
async function share({
	added = false,
	feels,
	session,
	text = TEXT,
	who = sharer,
}: {
	added?: boolean;
	feels?: Feels;
	session?: Session;
	text?: string;
	who?: SeededUser;
} = {}) {
	const sessionId = await seedSession(who.root, who.profileId, {
		contributedReflection: true,
		distilledText: text,
		mirrorText: "You sound worn down.",
		safeguardLevel: "none",
		state: "completed",
		...session,
	});
	await seedMetadata(who.root, sessionId, who.profileId, feels);
	if (added) {
		await addWords(sessionId);
	}
	await who.root.action(internal.jobs.reflectionAnonymizer.anonymize, {
		sessionId,
	});
	const pooled = await who.root.run((ctx) =>
		ctx.db.query("reflections").order("desc").first()
	);
	return { lineId: must(pooled, "a pooled reflection")._id, sessionId };
}

async function reflect(session: Session = {}, feels: Feels = {}) {
	const sessionId = await seedSession(reader.root, reader.profileId, {
		confirmationState: "confirmed",
		safeguardLevel: "none",
		state: "confirmed",
		...session,
	});
	await seedMetadata(reader.root, sessionId, reader.profileId, feels);
	return sessionId;
}
const line = (sessionId: Id<"sessions">, lineId?: string) =>
	reader.t.query(api.reflections.line.get, { lineId, now: NOW, sessionId });
const onScreen = async (sessionId: Id<"sessions">, lineId: string) =>
	(
		await reader.t.query(api.reflections.matchForSession, {
			lineId,
			now: NOW,
			sessionId,
		})
	).map((r) => r._id);

describe("the line", () => {
	it.each([false, true])("is a close one, with Xolace+ %s", async (on) => {
		plus.on = on;
		const { lineId } = await share();
		expect(await line(await reflect())).toEqual({ id: lineId, text: TEXT });
	});

	it.each([
		["another emotion", { primaryEmotion: "sadness" }],
		["its emotion's family only", { primaryEmotion: "stress" }],
		["a very different intensity", { intensity: 1 }],
		["no shared theme", { thematicTags: ["family"] }],
	] as [string, Feels][])("is none with %s", async (_, feels) => {
		await share({ feels });
		expect(await line(await reflect())).toBeNull();
	});

	it("is the closest in intensity, past sixty of their own", async () => {
		const { lineId } = await share({ text: "closest" });
		await share({ feels: { intensity: 7 }, text: "further" });
		const { lineId: mine } = await share({ who: reader });
		await reader.root.run(async (ctx) => {
			const { _creationTime, _id, ...row } = must(
				await ctx.db.get("reflections", mine),
				"their own"
			);
			for (let i = 0; i < 60; i++) {
				await ctx.db.insert("reflections", row);
			}
		});
		expect((await line(await reflect()))?.id).toBe(lineId);
	});

	it.each([
		["the switch is off", "PEER_LINE_ENABLED"],
		["their own can't be told apart", "REFLECTION_AUTHOR_KEY"],
	])("is none while %s", async (_, name) => {
		await share();
		vi.stubEnv(name, "");
		expect(await line(await reflect())).toBeNull();
	});

	it("is never asked for by someone else", async () => {
		await share();
		const sessionId = await reflect();
		await expect(
			sharer.t.query(api.reflections.line.get, { sessionId })
		).rejects.toThrow();
	});
});

describe("a hard session shows none, and takes back the one it showed", () => {
	it.each([
		["elevated", { safeguardLevel: "elevated" }],
		["a crisis", { escalationTriggered: true, safeguardLevel: "crisis" }],
		["escalated, then read as calm", { escalationTriggered: true }],
		["flagged, then read as calm", { flagLoweredAt: NOW }],
		["whose last words went unread", { wordsUnread: true }],
		["not read at all", { safeguardLevel: undefined }],
		["waiting for a new mirror", { state: "processing" }],
		["whose new mirror failed", { state: "error" }],
		[
			"a talk that was heard as heavy",
			{
				entryType: "talk",
				talkSafety: {
					level: "elevated",
					triggerConfidence: 0.9,
					triggerEvidence: "",
					triggerType: "implicit_risk_language",
				},
			},
		],
	] as [string, Session][])("one %s", async (_, turned) => {
		const { lineId } = await share();
		const sessionId = await reflect();
		expect((await line(sessionId))?.id).toBe(lineId);
		await reader.root.run((ctx) => ctx.db.patch("sessions", sessionId, turned));
		expect(await line(sessionId)).toBeNull();
		expect(await line(sessionId, lineId)).toBeNull();
	});

	it("one whose Understanding is unread", async () => {
		await share();
		const sessionId = await reflect({}, { classifierVersion: UNREAD_VERSION });
		expect(await line(sessionId)).toBeNull();
	});

	it.each([
		["soon after an escalation", HOUR_MS],
		["as the hold nearly ends, on a phone an hour fast", 71.5 * HOUR_MS],
	])("one %s", async (_, ago) => {
		await share();
		await reader.root.run((ctx) =>
			ctx.db.insert("escalation_events", {
				actionTaken: "resources_shown",
				createdAt: NOW - ago,
				emotionalProfileId: reader.profileId,
				resourcesPresented: [],
				reviewedByHuman: false,
				triggerConfidence: 1,
				triggerEvidence: "",
				triggerType: "crisis_keywords",
			})
		);
		const sessionId = await reflect();
		expect(
			await reader.t.query(api.reflections.line.get, {
				now: NOW + HOUR_MS,
				sessionId,
			})
		).toBeNull();
	});
});

describe("words added after the first mirror", () => {
	it.each([
		["read, and calm", false, true],
		["not on record as read", undefined, false],
	])("%s", async (_, wordsUnread, shows) => {
		await share({ added: true, session: { wordsUnread } });
		expect((await line(await reflect())) !== null).toBe(shows);
	});

	it("show their own session no line either, unless on record as read", async () => {
		await share();
		const sessionId = await reflect();
		await addWords(sessionId);
		expect(await line(sessionId)).toBeNull();
		await reader.root.run((ctx) =>
			ctx.db.patch("sessions", sessionId, { wordsUnread: false })
		);
		expect(await line(sessionId)).not.toBeNull();
	});
});

describe("whose words are never a line", () => {
	const none = async () => expect(await line(await reflect())).toBeNull();

	it("their own", async () => {
		await share({ who: reader });
		await none();
	});

	it("one Xolace seeded", async () => {
		await reader.root.mutation(internal.reflections.seed, {
			reflections: [
				{
					displayText: "seeded",
					intensity: 5,
					primaryEmotion: "anxiety",
					thematicTags: ["work"],
				},
			],
		});
		await none();
	});

	it.each([
		["from a heavy session", { safeguardLevel: "elevated" }],
		["the mirror's, as nothing was distilled", { distilledText: undefined }],
	] as [string, Session][])("one %s", async (_, session) => {
		await share({ session });
		await none();
	});

	it("one whose contributor was already leaving as it was pooled", async () => {
		await sharer.root.run((ctx) =>
			ctx.db.patch("users", sharer.userId, { accountStatus: "deleted" })
		);
		await share();
		await none();
	});
});

describe("a line that has gone since", () => {
	const gone: [string, (at: Awaited<ReturnType<typeof share>>) => unknown][] = [
		[
			"they reported it",
			({ lineId }) =>
				reader.t.mutation(api.reflections.reportReflection, {
					reason: "other",
					reflectionId: lineId,
				}),
		],
		[
			"they hid it",
			({ lineId }) =>
				reader.t.mutation(api.reflections.hide.hide, { reflectionId: lineId }),
		],
		[
			"staff removed it",
			({ lineId }) =>
				reader.root.run((ctx) =>
					ctx.db.patch("reflections", lineId, { status: "removed" })
				),
		],
		[
			"its contributor deleted the session",
			({ sessionId }) =>
				sharer.root.run(async (ctx) => {
					const { purgeSessions } = await import("../lib/sessionCascade");
					const session = await ctx.db.get("sessions", sessionId);
					await purgeSessions(ctx, sharer.profileId, session ? [session] : []);
				}),
		],
		[
			"its contributor took the share back, then deleted the session",
			({ sessionId }) =>
				sharer.root.run(async (ctx) => {
					const { purgeSessions } = await import("../lib/sessionCascade");
					await ctx.db.patch("sessions", sessionId, {
						contributedReflection: false,
					});
					const session = await ctx.db.get("sessions", sessionId);
					await purgeSessions(ctx, sharer.profileId, session ? [session] : []);
				}),
		],
		[
			"its contributor asked to leave",
			() => sharer.t.mutation(api.users.requestDeletion, {}),
		],
	];

	it.each(gone)(
		"is on neither the card nor the screen once %s",
		async (_, go) => {
			const shared = await share();
			const { lineId } = shared;
			const sessionId = await reflect({ state: "path_selected" });
			expect((await line(sessionId, lineId))?.id).toBe(lineId);
			await go(shared);
			expect(await line(sessionId)).toBeNull();
			expect(await line(sessionId, lineId)).toBeNull();
			const { lineId: other } = await share({
				text: "another",
				who: await asNewUser(3, reader.root),
			});
			expect(await onScreen(sessionId, lineId)).toEqual([other]);
		}
	);

	it("is none of theirs once they asked to leave, however many they shared", async () => {
		const { lineId } = await share();
		await sharer.root.run(async (ctx) => {
			const { _creationTime, _id, ...row } = must(
				await ctx.db.get("reflections", lineId),
				"the line"
			);
			for (let i = 0; i < 500; i++) {
				await ctx.db.insert("reflections", row);
			}
		});
		await sharer.t.mutation(api.users.requestDeletion, {});
		await sharer.root.finishAllScheduledFunctions(vi.runAllTimers);
		expect(await line(await reflect())).toBeNull();
	});

	it("is hidden for them alone", async () => {
		const { lineId } = await share({ who: await asNewUser(3, reader.root) });
		await sharer.t.mutation(api.reflections.hide.hide, {
			reflectionId: lineId,
		});
		expect((await line(await reflect()))?.id).toBe(lineId);
	});
});

describe("the screen the card opens", () => {
	it("has the line first, once, though four others would have filled it", async () => {
		const { lineId } = await share({ feels: { granularLabel: "dread" } });
		for (const text of ["a", "b", "c", "d", "e"]) {
			await share({ feels: { granularLabel: "worry" }, text });
		}
		const sessionId = await reflect(
			{ state: "path_selected" },
			{ granularLabel: "worry" }
		);
		const before = await reader.t.query(api.reflections.matchForSession, {
			sessionId,
		});
		expect(before.map((r) => r._id)).not.toContain(lineId);

		const shown = await onScreen(sessionId, lineId);
		expect(shown).toHaveLength(4);
		expect(shown.indexOf(lineId)).toBe(0);
		expect(new Set(shown).size).toBe(4);
	});

	it("is as it always was for an id that is no line", async () => {
		const { lineId } = await share();
		const sessionId = await reflect({ state: "path_selected" });
		expect(await onScreen(sessionId, "nonsense")).toEqual([lineId]);
	});
});
