// @vitest-environment edge-runtime
/**
 * What pieces tell PostHog (#1011), driven through the real generate,
 * making, rename, delete and push paths, with PostHog replaced by a
 * recorder, the words check and ElevenLabs faked at their module seams and
 * R2 in memory. Failure modes: an event carries a key outside its
 * allowlist (the description, the lyrics, a title, a session id); a crisis
 * reaches PostHog in any form; a block, refusal, failure or push isn't
 * sent, or is sent for a repeated tap; a failed capture fails the write it
 * rides in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { cancelWelcome } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";
import {
	ageBucketOf,
	capturePiece,
	PIECE_EVENT_KEYS,
	waitBucketOf,
} from "./analytics";
import { PieceRefused } from "./refusal";

type Captured = {
	distinctId?: string;
	event: string;
	properties?: Record<string, unknown>;
};

const h = vi.hoisted(() => ({
	captured: [] as Captured[],
	/** What the words check says. */
	check: { kind: "pass" } as { kind: string },
	/** How the making goes: made, refused by ElevenLabs, or an error. */
	compose: "made" as "made" | "names" | "error",
	/** Devices the push reached. */
	devices: 1,
	/** PostHog is down. */
	down: false,
}));

vi.mock("../posthog", () => ({
	posthog: {
		capture: async (_ctx: unknown, args: Captured) => {
			if (h.down) {
				throw new Error("posthog down");
			}
			h.captured.push(args);
		},
	},
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async () => h.check,
}));
vi.mock("../ai/pieces/provider", async (orig) => ({
	...(await orig<typeof import("../ai/pieces/provider")>()),
	composePiece: async (job: { lengthS: number }) => {
		if (h.compose === "names") {
			throw new PieceRefused({ kind: "names" });
		}
		if (h.compose === "error") {
			throw new Error("elevenlabs 500");
		}
		return {
			audio: new Uint8Array(10),
			c2pa: true,
			durationMs: job.lengthS * 1000,
			modelId: "music_v2_5",
			songMetadata: {
				genres: [],
				languages: [],
				title: "Morning Glass",
			},
		};
	},
}));
vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: async () => undefined,
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: async (_ctx: unknown, _bytes: Uint8Array, opts: { key: string }) =>
			opts.key,
	},
}));
vi.mock("../lib/pushNotifications", () => ({
	sendPushToProfile: async () => h.devices,
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => false));

// Wednesday 2026-10-21, noon UTC (test users have no timezone → UTC).
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const DESCRIPTION = "soft rain on a window, slow piano";
const LYRICS = "the window hums\nI hum back";

beforeEach(() => {
	h.captured = [];
	h.check = { kind: "pass" };
	h.compose = "made";
	h.down = false;
	h.devices = 1;
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
});

afterEach(() => {
	vi.useRealTimers();
});

/** A maker with notifications on, so the ready push can go. */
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

const generate = (
	user: SeededUser,
	args: Partial<{
		composed: Record<string, boolean>;
		lengthS: number;
		lyrics: string;
		price: number;
		requestId: string;
	}> = {}
) =>
	user.t.action(api.pieces.make.generate, {
		description: DESCRIPTION,
		lengthS: 60,
		price: 100,
		requestId: crypto.randomUUID(),
		...args,
	});

const makeAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

const named = (event: string) => h.captured.filter((c) => c.event === event);

/** Every captured event keeps only its own allowlisted keys. */
function expectAllowlisted() {
	for (const { event, properties } of h.captured) {
		const allowed: readonly string[] =
			PIECE_EVENT_KEYS[event as keyof typeof PIECE_EVENT_KEYS];
		expect(allowed, event).toBeDefined();
		for (const key of Object.keys(properties ?? {})) {
			expect(allowed, `${event}.${key}`).toContain(key);
		}
	}
}

/** No event, anywhere, holds the maker's words or a crisis. */
function expectNothingWritten() {
	const sent = JSON.stringify(h.captured);
	for (const words of [DESCRIPTION, LYRICS, "Morning Glass", "crisis"]) {
		expect(sent).not.toContain(words);
	}
}

describe("capturePiece", () => {
	it("drops any key outside the event's allowlist", async () => {
		const user = await maker();
		await user.root.run(async (ctx) => {
			await capturePiece(ctx, "piece_renamed", user.profileId, {
				pieceId: "p1" as Id<"pieces">,
				// What a careless caller might add.
				...({ sessionId: "s1", title: "Morning Glass" } as object),
			} as { pieceId: Id<"pieces"> });
		});
		expect(h.captured).toEqual([
			{
				distinctId: user.profileId,
				event: "piece_renamed",
				properties: { pieceId: "p1" },
			},
		]);
	});

	it("never sends an event carrying a crisis, under any key", async () => {
		const user = await maker();
		await user.root.run(async (ctx) => {
			await capturePiece(ctx, "piece_refused", user.profileId, {
				kind: "crisis" as "content",
				length_s: 60,
				plan: "free",
			});
		});
		expect(h.captured).toEqual([]);
	});

	it("never fails the write it rides in", async () => {
		const user = await maker();
		h.down = true;
		const started = await generate(user);
		expect(started.outcome).toBe("started");
	});
});

describe("the buckets", () => {
	const MIN = 60_000;
	const DAY = 24 * 60 * MIN;
	it("bucket a wait and an age coarsely", () => {
		expect([0.5, 1.5, 3, 10, 20].map((m) => waitBucketOf(m * MIN))).toEqual([
			"under_1m",
			"1m_2m",
			"2m_5m",
			"5m_15m",
			"over_15m",
		]);
		expect(
			[30 * MIN, 0.5 * DAY, 3 * DAY, 10 * DAY, 40 * DAY].map(ageBucketOf)
		).toEqual(["under_1h", "1h_1d", "1d_7d", "7d_30d", "over_30d"]);
	});
});

describe("generate and what comes of it", () => {
	it("starts, makes and tells: started, ready and the push", async () => {
		const user = await maker();
		const started = await generate(user, {
			composed: { editedDescription: true, lyricsDrafted: true },
			lyrics: LYRICS,
		});
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		await makeAll(user);

		expect(named("piece_started")).toEqual([
			{
				distinctId: user.profileId,
				event: "piece_started",
				properties: {
					edited_description: true,
					edited_lyrics: false,
					edited_sections: false,
					instrumental: false,
					length_s: 60,
					lyrics: "drafted",
					made_again: false,
					origin: "make_tab",
					pieceId: started.pieceId,
					plan: "free",
					price: 100,
					sections_edited: false,
					words_reused: false,
				},
			},
		]);
		expect(named("piece_ready").map((c) => c.properties)).toEqual([
			{
				duration_short: false,
				length_s: 60,
				pieceId: started.pieceId,
				plan: "free",
				price: 100,
				// The fake clock runs every timer, so the wait isn't real here.
				wait_bucket: expect.any(String),
			},
		]);
		expect(named("piece_notice_sent").map((c) => c.properties)).toEqual([
			{ outcome: "ready" },
		]);
		expectAllowlisted();
		expectNothingWritten();
	});

	it("an older app's tap, with no flags, reads as its own words, unedited", async () => {
		const user = await maker();
		await generate(user);
		expect(named("piece_started")[0]?.properties).toMatchObject({
			edited_description: false,
			instrumental: true,
			lyrics: "none",
			words_reused: false,
		});
	});

	it("a repeated tap starts nothing twice", async () => {
		const user = await maker();
		const requestId = crypto.randomUUID();
		await generate(user, { requestId });
		await generate(user, { requestId });
		expect(named("piece_started")).toHaveLength(1);
		expect(named("piece_blocked")).toEqual([]);
	});

	it("a tap while another piece makes is blocked as making_one", async () => {
		const user = await maker();
		await generate(user);
		await generate(user);
		expect(named("piece_blocked").map((c) => c.properties)).toEqual([
			{ length_s: 60, plan: "free", reason: "making_one" },
		]);
	});

	it("a tap the balance can't cover is blocked as insufficient_credits", async () => {
		const user = await maker();
		// A free maker's 300 credits go on one 3-minute piece.
		await generate(user, { lengthS: 180, price: 300 });
		await makeAll(user);
		expect((await generate(user)).outcome).toBe("short");
		expect(named("piece_blocked").map((c) => c.properties)).toEqual([
			{ length_s: 60, plan: "free", reason: "insufficient_credits" },
		]);
	});

	it("a price that moved is no block", async () => {
		const user = await maker();
		expect((await generate(user, { price: 1 })).outcome).toBe("priceChanged");
		expect(h.captured).toEqual([]);
	});

	it("words Xolace's check turns away are refused by kind", async () => {
		const user = await maker();
		h.check = { kind: "content" };
		expect((await generate(user)).outcome).toBe("refused");
		expect(named("piece_refused").map((c) => c.properties)).toEqual([
			{ kind: "content", length_s: 60, plan: "free" },
		]);
	});

	it("a crisis never reaches PostHog", async () => {
		const user = await maker();
		h.check = { kind: "crisis" };
		expect((await generate(user)).outcome).toBe("crisis");
		expect(h.captured).toEqual([]);
	});

	it("ElevenLabs refusing names is refused as names, then the push", async () => {
		const user = await maker();
		h.compose = "names";
		await generate(user);
		await makeAll(user);
		expect(named("piece_refused").map((c) => c.properties)).toEqual([
			{ kind: "names", length_s: 60, plan: "free" },
		]);
		expect(named("piece_notice_sent").map((c) => c.properties)).toEqual([
			{ outcome: "failed" },
		]);
	});

	it("an ElevenLabs error fails as elevenlabs", async () => {
		const user = await maker();
		h.compose = "error";
		const started = await generate(user);
		await makeAll(user);
		expect(named("piece_failed").map((c) => c.properties)).toEqual([
			{
				kind: "elevenlabs",
				length_s: 60,
				pieceId: started.outcome === "started" ? started.pieceId : null,
				plan: "free",
			},
		]);
	});
});

describe("the notice", () => {
	it("says which switch kept the push back, or that no device had it", async () => {
		const user = await maker();
		await user.t.mutation(api.pieces.settings.setPush, { on: false });
		await generate(user);
		await makeAll(user);
		h.devices = 0;
		await user.t.mutation(api.pieces.settings.setPush, { on: true });
		await generate(user);
		await makeAll(user);
		expect(named("piece_notice_sent").map((c) => c.properties)).toEqual([
			{ outcome: "ready", suppressed: "pieces_off" },
			{ outcome: "ready", suppressed: "no_device" },
		]);
	});
});

describe("after a piece is made", () => {
	it("a rename and a delete send only the piece's id and facts", async () => {
		const user = await maker();
		const started = await generate(user);
		if (started.outcome !== "started") {
			throw new Error(started.outcome);
		}
		await makeAll(user);
		await user.t.mutation(api.pieces.pieces.rename, {
			pieceId: started.pieceId,
			title: "For Ama",
		});
		await user.t.mutation(api.pieces.pieces.remove, {
			pieceId: started.pieceId,
		});
		expect(named("piece_renamed").map((c) => c.properties)).toEqual([
			{ pieceId: started.pieceId },
		]);
		expect(named("piece_deleted").map((c) => c.properties)).toEqual([
			{ age_bucket: "under_1h", pieceId: started.pieceId, played: false },
		]);
		expect(JSON.stringify(h.captured)).not.toContain("For Ama");
		expectAllowlisted();
	});
});
