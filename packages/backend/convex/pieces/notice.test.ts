// @vitest-environment edge-runtime
/**
 * Telling a maker their piece is ready (#1005), through `pieces.make.generate`
 * with ElevenLabs faked at `fetch`, R2 in memory and the push caught where it
 * leaves for the maker's devices (`sendPushToProfile`). Failure modes: the
 * push carries the lyrics or the description, or nothing of the title; a
 * failed or refused piece goes untold, or names the wrong credits; the push
 * follows outreach's quiet hours, or ignores the Pieces switch or the main
 * one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import { cancelWelcome } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import { yourPieces } from "../test/pieces.helpers";

const bucket = vi.hoisted(() => new Map<string, Uint8Array>());
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: async (_ctx: unknown, key: string) => {
			bucket.delete(key);
		},
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: async (
			_ctx: unknown,
			bytes: Uint8Array,
			opts: { key: string; type: string }
		) => {
			bucket.set(opts.key, new Uint8Array(bytes));
			return opts.key;
		},
	},
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async () => ({ kind: "pass" }),
}));
type Pushed = {
	emotionalProfileId: string;
	notification: { title?: string; body?: string; data?: unknown };
};
const pushes = vi.hoisted(() => ({ sent: [] as Pushed[] }));
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: async (_ctx: unknown, args: Pushed) => {
		pushes.sent.push(args);
		return 1;
	},
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => false));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const DESCRIPTION = "soft rain on a window, slow piano, a little hope";
const LYRICS = "I kept the light on for you";

/** A detailed-compose response: JSON, then an MP3 as long as asked. */
function detailed(json: unknown, ms: number) {
	const boundary = "b0undary42";
	const enc = new TextEncoder();
	const head = enc.encode(
		`--${boundary}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(json)}\r\n--${boundary}\r\nContent-Type: audio/mpeg\r\n\r\n`
	);
	const audio = new Uint8Array(ms * 24);
	const tail = enc.encode(`\r\n--${boundary}--\r\n`);
	const body = new Uint8Array(head.length + audio.length + tail.length);
	body.set(head, 0);
	body.set(audio, head.length);
	body.set(tail, head.length + audio.length);
	return new Response(body, {
		headers: { "content-type": `multipart/mixed; boundary=${boundary}` },
	});
}

const titled = (title: string | undefined) => ({
	composition_plan: {
		negative_global_styles: [],
		positive_global_styles: ["ambient"],
		sections: [],
	},
	...(title && {
		song_metadata: {
			description: "A warm ambient piece",
			genres: ["ambient"],
			is_explicit: false,
			languages: [],
			title,
		},
	}),
});

type Body = {
	music_length_ms?: number;
	composition_plan?: { chunks: { duration_ms: number }[] };
};

/** ElevenLabs as the test sets it: a piece with this title, or an answer. */
const elevenlabs = vi.hoisted(() => ({
	answer: null as (() => Response) | null,
	title: "Morning Glass" as string | undefined,
}));

beforeEach(() => {
	bucket.clear();
	pushes.sent = [];
	elevenlabs.answer = null;
	elevenlabs.title = "Morning Glass";
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) => {
			if (elevenlabs.answer) {
				return elevenlabs.answer();
			}
			if (url.includes("/v1/music/plan")) {
				return new Response(JSON.stringify({ chunks: [] }));
			}
			const body = JSON.parse(String(init.body)) as Body;
			const asked =
				body.composition_plan?.chunks.reduce((s, c) => s + c.duration_ms, 0) ??
				body.music_length_ms ??
				0;
			return detailed(titled(elevenlabs.title), asked);
		})
	);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

/** A maker who allowed notifications: the main switch is on. */
async function maker(n = 1) {
	const user = await asNewUser(n);
	await cancelWelcome(user.root);
	await user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				notifications: { ...prefs.notifications, enabled: true },
			});
		}
	});
	return user;
}

async function make(user: SeededUser, lyrics?: string) {
	const started = await user.t.action(api.pieces.make.generate, {
		description: DESCRIPTION,
		lengthS: 60,
		...(lyrics && { lyrics }),
		price: 100,
		requestId: crypto.randomUUID(),
	});
	if (started.outcome !== "started") {
		throw new Error(`expected a start, got ${started.outcome}`);
	}
	// The making and the push it schedules; never the 7-day expiry.
	vi.advanceTimersByTime(0);
	await user.root.finishInProgressScheduledFunctions();
	vi.advanceTimersByTime(0);
	await user.root.finishInProgressScheduledFunctions();
	return started.pieceId;
}

describe("the ready push (#1005)", () => {
	it("is titled with the piece's title and says only that it's ready", async () => {
		const user = await maker();
		const pieceId = await make(user, LYRICS);

		expect(pushes.sent).toEqual([
			{
				emotionalProfileId: user.profileId,
				notification: expect.objectContaining({
					body: "Your piece is ready. Tap to hear it.",
					data: { pieceId, type: "piece_ready" },
					title: "Morning Glass",
				}),
			},
		]);
		const said = JSON.stringify(pushes.sent);
		expect(said).not.toContain(LYRICS);
		expect(said).not.toContain(DESCRIPTION);
	});

	it('says only "Your piece" when ElevenLabs sends no title, never the description\'s words', async () => {
		elevenlabs.title = undefined;
		const user = await maker();
		await make(user);

		expect(pushes.sent.map((p) => p.notification.title)).toEqual([
			"Your piece",
		]);
		expect(JSON.stringify(pushes.sent)).not.toContain("soft rain");
	});

	it("takes the maker's own title once they've renamed the piece", async () => {
		const user = await maker();
		const pieceId = await make(user);
		await user.t.mutation(api.pieces.pieces.rename, {
			pieceId,
			title: "For Ama",
		});
		pushes.sent = [];

		await user.root.mutation(internal.pieces.notice.push, { pieceId });

		expect(pushes.sent.map((p) => p.notification.title)).toEqual(["For Ama"]);
	});
});

/** Merges into the maker's notification preferences, as the app's writes do. */
const setNotifications = (user: SeededUser, partial: Record<string, unknown>) =>
	user.root.run(async (ctx) => {
		const prefs = await ctx.db
			.query("preferences")
			.withIndex("by_profile", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.unique();
		if (prefs) {
			await ctx.db.patch("preferences", prefs._id, {
				notifications: { ...prefs.notifications, ...partial },
			});
		}
	});

describe("the Pieces switch (#1005)", () => {
	it("is on until the maker turns it off, and then the pushes stop", async () => {
		const user = await maker();
		expect(await user.t.query(api.pieces.settings.getPush, {})).toBe(true);

		await user.t.mutation(api.pieces.settings.setPush, { on: false });
		await make(user);

		expect(await user.t.query(api.pieces.settings.getPush, {})).toBe(false);
		expect(pushes.sent).toEqual([]);
	});

	it("turned back on, lets the next push through", async () => {
		const user = await maker();
		await user.t.mutation(api.pieces.settings.setPush, { on: false });
		await user.t.mutation(api.pieces.settings.setPush, { on: true });
		await make(user);

		expect(pushes.sent).toHaveLength(1);
	});

	it("stays as set when a client echoes the whole notifications object back", async () => {
		const user = await maker();
		await user.t.mutation(api.pieces.settings.setPush, { on: false });
		const prefs = await user.t.query(api.preferences.get, {});
		if (!prefs) {
			throw new Error("no preferences");
		}
		await user.t.mutation(api.preferences.update, {
			notifications: prefs.notifications,
		});

		expect(await user.t.query(api.pieces.settings.getPush, {})).toBe(false);
	});

	it("sends nothing while the main switch is off", async () => {
		const user = await maker();
		await setNotifications(user, { enabled: false });
		await make(user);

		expect(pushes.sent).toEqual([]);
	});

	it("ignores quiet hours: the push goes at once", async () => {
		const user = await maker();
		// Reachable 17:00 to 23:59 only: noon UTC is quiet.
		await setNotifications(user, {
			quietWindow: { dontReachAfter: 23, dontReachBefore: 17 },
			timezone: "UTC",
		});
		await make(user);

		expect(pushes.sent).toHaveLength(1);
	});
});

describe("the failed push (#1005)", () => {
	it("says the piece didn't come through and gives the credits back by number", async () => {
		elevenlabs.answer = () => new Response("upstream down", { status: 500 });
		const user = await maker();
		const pieceId = await make(user);

		expect(pushes.sent).toEqual([
			{
				emotionalProfileId: user.profileId,
				notification: expect.objectContaining({
					body: "Your 100 credits are back. Your words are waiting if you want to try again.",
					data: { pieceId, type: "piece_failed" },
					title: "Your piece didn't come through",
				}),
			},
		]);
	});

	it("goes out the same way when ElevenLabs turned the words away", async () => {
		elevenlabs.answer = () =>
			new Response(
				JSON.stringify({
					detail: {
						code: "bad_request",
						data: { reason: "harmful_content" },
						message: "Your prompt appears to have violated our Terms.",
						request_id: "req_1",
						status: "bad_prompt",
						type: "invalid_request",
					},
				}),
				{ headers: { "content-type": "application/json" }, status: 400 }
			);
		const user = await maker();
		const pieceId = await make(user, LYRICS);

		expect(pushes.sent.map((p) => p.notification)).toEqual([
			expect.objectContaining({
				data: { pieceId, type: "piece_failed" },
				title: "Your piece didn't come through",
			}),
		]);
	});
});

const unseen = (user: SeededUser) => user.t.query(api.pieces.notice.unseen, {});

describe("pieces the maker hasn't seen yet: the Make tab's dot (#1005)", () => {
	it("lists a piece once it settles, until the maker opens their pieces", async () => {
		const user = await maker();
		const pieceId = await make(user);

		expect(await unseen(user)).toEqual([
			{ _id: pieceId, state: "ready", title: "Morning Glass" },
		]);

		await user.t.mutation(api.pieces.notice.markSeen, {});
		expect(await unseen(user)).toEqual([]);
	});

	it("names a ready piece as its push does: the maker's title, else ElevenLabs', else \"Your piece\"", async () => {
		elevenlabs.title = undefined;
		const user = await maker();
		const pieceId = await make(user);
		expect(await unseen(user)).toEqual([
			{ _id: pieceId, state: "ready", title: "Your piece" },
		]);

		await user.t.mutation(api.pieces.pieces.rename, {
			pieceId,
			title: "For Ama",
		});
		expect(await unseen(user)).toEqual([
			{ _id: pieceId, state: "ready", title: "For Ama" },
		]);
	});

	it("lists a failed or refused piece as failed, with the credits back", async () => {
		elevenlabs.answer = () => new Response("upstream down", { status: 500 });
		const user = await maker();
		const pieceId = await make(user);

		expect(await unseen(user)).toEqual([
			{ _id: pieceId, released: 100, state: "failed" },
		]);
	});

	it("never lists a piece still on its way, nor another maker's", async () => {
		const user = await maker();
		await make(user);
		const other = await maker(2);
		await other.t.action(api.pieces.make.generate, {
			description: DESCRIPTION,
			lengthS: 60,
			price: 100,
			requestId: crypto.randomUUID(),
		});

		expect(await unseen(other)).toEqual([]);
		await other.t.mutation(api.pieces.notice.markSeen, {});
		expect(await unseen(user)).toHaveLength(1);
	});
});

describe("a ready piece is New until it's played once (#1005)", () => {
	const isNew = async (user: SeededUser) =>
		(await yourPieces(user)).map((p) => p.isNew);

	it("shows New until its maker plays it", async () => {
		const user = await maker();
		const pieceId = await make(user);
		expect(await isNew(user)).toEqual([true]);
		const [card] = await user.t.query(api.pieces.pieces.thread, {});
		expect(card).toMatchObject({ isNew: true });

		await user.t.mutation(api.pieces.notice.markPlayed, { pieceId });
		expect(await isNew(user)).toEqual([false]);
	});

	it("stays New when someone else claims to have played it", async () => {
		const user = await maker();
		const pieceId = await make(user);
		const other = await maker(2);

		await other.t.mutation(api.pieces.notice.markPlayed, { pieceId });
		expect(await isNew(user)).toEqual([true]);
	});
});
