// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { must } from "../test/must.helpers";
import { talkClockOf, talkCue } from "./clock";

const REOPENED_KEY_300 = /^\d+\.300\.r/;

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => true));

const SECRET = "wsec_test";
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
	vi.useFakeTimers({ toFake: ["Date"] });
	vi.setSystemTime(Date.UTC(2026, 9, 21, 12));
	vi.stubEnv("ELEVENLABS_WEBHOOK_SECRET", SECRET);
	vi.stubEnv("ELEVENLABS_AGENTS_API_KEY", "key");
	fetchMock = vi.fn(async () => new Response(null, { status: 200 }));
	vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

interface Line {
	role: "person" | "companion";
	text: string;
}
const key = () => ({ secret: crypto.randomUUID(), startedAt: Date.now() });
const secondsLeft = async (user: SeededUser) =>
	(await user.t.query(api.talk.time.left, { now: Date.now() }))?.secondsLeft;

async function sign(body: string) {
	const t = Math.floor(Date.now() / 1000);
	const k = await crypto.subtle.importKey(
		"raw",
		new TextEncoder().encode(SECRET),
		{ hash: "SHA-256", name: "HMAC" },
		false,
		["sign"]
	);
	const digest = await crypto.subtle.sign(
		"HMAC",
		k,
		new TextEncoder().encode(`${t}.${body}`)
	);
	return `t=${t},v0=${Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

async function webhook(
	user: SeededUser,
	conversationId: string,
	durationS: number,
	extra: { sessionId: string; talkKey: string }
) {
	const body = JSON.stringify({
		data: {
			conversation_id: conversationId,
			conversation_initiation_client_data: { custom_llm_extra_body: extra },
			metadata: { call_duration_secs: durationS },
		},
		type: "post_call_transcription",
	});
	const res = await user.root.fetch("/webhooks/elevenlabs", {
		body,
		headers: { "ElevenLabs-Signature": await sign(body) },
		method: "POST",
	});
	expect(res.status).toBe(200);
}

async function sync(
	user: SeededUser,
	sessionId: Id<"sessions">,
	talkKey: string,
	lines: Line[],
	reply: string
) {
	const bound = await user.t.mutation(internal.talk.turns.syncLines, {
		lines,
		sessionId,
		talkKey,
	});
	await user.t.mutation(internal.talk.turns.syncLines, {
		reply: { seq: lines.length, text: reply },
		sessionId,
		talkKey,
	});
	return bound;
}

async function talkToMirror(user: SeededUser) {
	const { sessionId, talkKey } = await user.t.mutation(
		internal.talk.session.start,
		key()
	);
	await user.t.mutation(api.talk.session.attachConversation, {
		conversationId: "conv_1",
		sessionId,
	});
	expect(
		await sync(
			user,
			sessionId,
			talkKey,
			[{ role: "person", text: "Work is too much." }],
			"What part weighs most?"
		)
	).toBe(true);
	expect(await user.t.mutation(api.talk.session.end, { sessionId })).toBe(true);
	await webhook(user, "conv_1", 300, { sessionId, talkKey });
	const audio = await user.root.run((ctx) =>
		ctx.storage.store(new Blob(["mp3"]))
	);
	await user.root.run((ctx) =>
		ctx.db.patch("sessions", sessionId, {
			mirrorAudioStorageId: audio,
			mirrorText: "It's a lot.",
			state: "mirror_delivered",
		})
	);
	expect(await secondsLeft(user)).toBe(1500);
	return sessionId;
}

const session = (user: SeededUser, id: Id<"sessions">) =>
	user.root.run((ctx) => ctx.db.get("sessions", id));

describe("talk.reopen.start (#604)", () => {
	it("continues the thread, remakes the mirror from all of it, and charges its own opening", async () => {
		const user = await asNewUser();
		const sessionId = await talkToMirror(user);

		await user.root.run(async (ctx) => {
			await ctx.db.patch("sessions", sessionId, {
				gapNamed: true,
				requiresFollowUp: true,
			});
			await ctx.db.insert("session_turns", {
				createdAt: Date.now(),
				modelVersion: "",
				revisedMirrorText: "",
				sessionId,
				turnNumber: 1,
				userFeedback: "not_quite",
			});
		});
		const escalation = {
			actionTaken: "crisis_line_presented" as const,
			emotionalProfileId: user.profileId,
			resourcesPresented: [],
			sessionId,
			triggerConfidence: 0.9,
			triggerEvidence: "x",
			triggerType: "explicit_crisis_language" as const,
		};
		const eventId = await user.root.mutation(
			internal.escalation.events.create,
			escalation
		);

		const { talkKey } = await user.t.mutation(internal.talk.reopen.start, {
			sessionId,
			...key(),
		});
		expect(talkKey).toMatch(REOPENED_KEY_300);
		expect(await secondsLeft(user)).toBe(1200);
		expect((await session(user, sessionId))?.talkMemory).toContain(
			"Them: Work is too much."
		);

		await user.t.mutation(api.talk.session.attachConversation, {
			conversationId: "conv_2",
			sessionId,
		});
		const reopened: Line[] = [
			{ role: "person", text: "And my sister isn't speaking to me." },
		];
		expect(
			await sync(user, sessionId, talkKey, reopened, "That's a second weight.")
		).toBe(true);
		expect(await user.t.query(api.talk.turns.thread, { sessionId })).toEqual([
			{ role: "person", text: "Work is too much." },
			{ role: "companion", text: "What part weighs most?" },
			{ role: "person", text: "And my sister isn't speaking to me." },
			{ role: "companion", text: "That's a second weight." },
		]);

		expect(await user.t.mutation(api.talk.session.end, { sessionId })).toBe(
			true
		);
		const ended = await session(user, sessionId);
		expect(ended?.state).toBe("processing");
		expect(ended?.rawInput).toBe(
			"Work is too much.\nAnd my sister isn't speaking to me."
		);
		expect(ended?.mirrorAudioStorageId).toBeUndefined();
		expect(ended?.gapNamed).toBeUndefined();
		expect(ended?.requiresFollowUp).toBeUndefined();
		expect(ended?.escalationTriggered).toBe(true);
		expect(
			await user.t.query(api.sessionTurns.listBySession, { sessionId })
		).toEqual([]);
		expect(
			await user.root.mutation(internal.escalation.events.create, escalation)
		).toBe(eventId);

		await webhook(user, "conv_2", 120, { sessionId, talkKey });
		expect(await secondsLeft(user)).toBe(1380);
		await webhook(user, "conv_1", 300, { sessionId, talkKey: "1.900.stale" });
		expect(await secondsLeft(user)).toBe(1380);
		const deleted = fetchMock.mock.calls
			.map(([url]) => String(url))
			.filter((u) => u.includes("/conversations/"));
		expect(deleted.some((u) => u.endsWith("/conv_2"))).toBe(true);
	});

	it("with nothing new said, goes back to its mirror and gives the time back", async () => {
		const user = await asNewUser();
		const sessionId = await talkToMirror(user);
		const { talkKey } = await user.t.mutation(internal.talk.reopen.start, {
			sessionId,
			...key(),
		});
		await user.t.mutation(internal.talk.turns.syncLines, {
			reply: { seq: 0, text: "Back again?" },
			sessionId,
			talkKey,
		});
		expect(await user.t.mutation(api.talk.session.end, { sessionId })).toBe(
			true
		);
		expect(
			await user.t.query(api.talk.turns.thread, { sessionId })
		).toHaveLength(2);
		const back = await session(user, sessionId);
		expect(back?.state).toBe("mirror_delivered");
		expect(back?.mirrorAudioStorageId).toBeDefined();
		expect(await secondsLeft(user)).toBe(1500);
	});

	it("serves the memory it read after personal memory was turned off and on", async () => {
		const user = await asNewUser();
		const sessionId = await talkToMirror(user);
		for (const on of [false, true]) {
			await user.t.mutation(api.preferences.update, {
				personalMemoryEnabled: on,
			});
		}

		const { talkKey } = await user.t.mutation(internal.talk.reopen.start, {
			sessionId,
			...key(),
		});

		const turn = await user.root.query(internal.talk.remember.forTurn, {
			sessionId,
			talkKey,
		});
		expect(turn?.memory).toContain("Them: Work is too much.");
	});

	it("stamps its copy of memory, and serves none of it once memory is turned off and on", async () => {
		const user = await asNewUser();
		const sessionId = await talkToMirror(user);
		const { talkKey } = await user.t.mutation(internal.talk.reopen.start, {
			sessionId,
			...key(),
		});
		const stamped = await user.root.run((ctx) =>
			ctx.db.get("sessions", sessionId)
		);
		expect(stamped?.talkMemoryGeneration).toBe(0);
		const before = await user.root.query(internal.talk.remember.forTurn, {
			sessionId,
			talkKey,
		});
		expect(before?.memory).toContain("Them: Work is too much.");

		for (const on of [false, true]) {
			await user.t.mutation(api.preferences.update, {
				personalMemoryEnabled: on,
			});
		}

		const turn = await user.root.query(internal.talk.remember.forTurn, {
			sessionId,
			talkKey,
		});
		expect(turn?.memory).not.toContain("Work is too much");
		expect(turn?.recall).toBe("");
	});

	it("keeps the conversation's one kit item, so it names no second kit (#1250)", async () => {
		const user = await asNewUser();
		const sessionId = await talkToMirror(user);
		const kitTool = await user.root.run(async (ctx) => {
			const id = await ctx.db.insert("memory_items", {
				createdAt: Date.now(),
				emotionalProfileId: user.profileId,
				fromKit: true,
				importance: 0.6,
				lastSeenAt: Date.now(),
				latest: true,
				origin: "stated",
				sightings: 1,
				source: { kind: "user" },
				status: "confirmed",
				text: "Ten minutes away",
				type: "tool",
				version: 1,
			});
			await ctx.db.patch("sessions", sessionId, { talkKit: { toolId: id } });
			return id;
		});

		await user.t.mutation(internal.talk.reopen.start, { sessionId, ...key() });

		expect((await session(user, sessionId))?.talkKit?.toolId).toBe(kitTool);
	});

	it("only reopens from the mirror, and not under 2 min left", async () => {
		const user = await asNewUser();
		const { sessionId } = await user.t.mutation(
			internal.talk.session.start,
			key()
		);
		await expect(
			user.t.mutation(internal.talk.reopen.start, { sessionId, ...key() })
		).rejects.toThrow("not_reopenable");

		const other = await asNewUser(2, user.root);
		const mirrored = await talkToMirror(other);
		for (const [conversationId, durationS] of [
			["conv_3", 900],
			["conv_4", 300],
			["conv_5", 181],
		] as const) {
			const { sessionId: next, talkKey } = await other.t.mutation(
				internal.talk.session.start,
				key()
			);
			await other.t.mutation(api.talk.session.attachConversation, {
				conversationId,
				sessionId: next,
			});
			await webhook(other, conversationId, durationS, {
				sessionId: next,
				talkKey,
			});
		}
		expect(await secondsLeft(other)).toBe(119);
		await expect(
			other.t.mutation(internal.talk.reopen.start, {
				sessionId: mirrored,
				...key(),
			})
		).rejects.toThrow("talk_time_used");
	});
});

describe("talk.turns.syncLines", () => {
	it("keeps audio tags out of the stored thread", async () => {
		const user = await asNewUser();
		const { sessionId, talkKey } = await user.t.mutation(
			internal.talk.session.start,
			key()
		);
		await sync(
			user,
			sessionId,
			talkKey,
			[{ role: "person", text: "Family stuff." }],
			"[slow] That can sit heavy."
		);
		await sync(
			user,
			sessionId,
			talkKey,
			[
				{ role: "person", text: "Family stuff." },
				{
					role: "companion",
					text: "[slow] That can sit heavy. [sighs] What's going on?",
				},
				{ role: "person", text: "Drifting." },
			],
			"Drifting how?"
		);
		expect(await user.t.query(api.talk.turns.thread, { sessionId })).toEqual([
			{ role: "person", text: "Family stuff." },
			{ role: "companion", text: "That can sit heavy. What's going on?" },
			{ role: "person", text: "Drifting." },
			{ role: "companion", text: "Drifting how?" },
		]);
	});
});

describe("wrap-up cues (#582, #604)", () => {
	const cueAt = (talkKey: string, elapsedS: number) =>
		talkCue(
			must(
				talkClockOf(
					talkKey,
					[{ role: "person", text: "hi" }],
					1000 + elapsedS * 1000
				),
				"a talk clock"
			)
		).note;

	it("are compressed to any ceiling under 15 min, never opening in wrap-up", () => {
		expect(cueAt("1000.900.abc", 590)).not.toContain("nearing its end");
		expect(cueAt("1000.900.abc", 610)).toContain("nearing its end");
		expect(cueAt("1000.300.rabc", 10)).not.toContain("nearing its end");
		expect(cueAt("1000.300.rabc", 200)).toContain("nearing its end");
		expect(cueAt("1000.300.rabc", 260)).toContain("ends soon");
		expect(cueAt("1000.180.abc", 10)).not.toContain("no new threads");
		expect(cueAt("1000.180.abc", 110)).not.toContain("nearing its end");
		expect(cueAt("1000.180.abc", 130)).toContain("nearing its end");
		expect(cueAt("1000.180.abc", 160)).toContain("ends soon");
	});

	it("a talk held short by credits gets its wrap-up about a minute before the hold ends, never at its start, and ends at the hold (#967)", () => {
		expect(cueAt("1000.120.abc", 0)).not.toContain("no new threads");
		expect(cueAt("1000.120.abc", 50)).not.toContain("nearing its end");
		expect(cueAt("1000.120.abc", 65)).toContain("nearing its end");
		expect(cueAt("1000.120.abc", 110)).toContain("ends soon");
		expect(
			talkCue(
				must(
					talkClockOf(
						"1000.120.abc",
						[{ role: "person", text: "hi" }],
						121_000
					),
					"a talk clock"
				)
			).closing
		).toBe(true);
		expect(cueAt("1000.150.rabc", 80)).not.toContain("nearing its end");
		expect(cueAt("1000.150.rabc", 95)).toContain("nearing its end");
	});

	it("a talk held short by credits hears it ends soon about a minute before the hold ends (#967)", () => {
		expect(cueAt("1000.300.abc", 235)).not.toContain("ends soon");
		expect(cueAt("1000.300.abc", 245)).toContain("ends soon");
		expect(cueAt("1000.600.abc", 515)).not.toContain("ends soon");
		expect(cueAt("1000.600.abc", 525)).toContain("ends soon");
		expect(cueAt("1000.900.abc", 775)).not.toContain("ends soon");
		expect(cueAt("1000.900.abc", 785)).toContain("ends soon");
	});

	it("at crisis keep the clock and point every cue to help, not the mirror (#581)", () => {
		const crisisAt = (elapsedS: number) =>
			talkCue(
				must(
					talkClockOf(
						"1000.300.abc",
						[{ role: "person", text: "hi" }],
						1000 + elapsedS * 1000
					),
					"a talk clock"
				),
				true
			);
		expect(crisisAt(210).note).not.toContain("mirror");
		expect(crisisAt(210).note).toContain("who they can reach");
		expect(crisisAt(300).closing).toBe(true);
		expect(crisisAt(300).note).toContain("help on their screen");
		expect(crisisAt(300).note).not.toContain("mirror");
	});
});
