// @vitest-environment edge-runtime
/**
 * What pieces tell PostHog (#1011), driven through the real generate,
 * making, rename, delete and push paths, with PostHog replaced by a
 * recorder, the words check and ElevenLabs faked at their module seams and
 * R2 in memory. Failure modes: an event carries a key outside its
 * allowlist (the description, the lyrics, a title, a session id); a crisis
 * reaches PostHog in any form; a failed capture fails the write it rides in.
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
import { capturePiece, PIECE_EVENT_KEYS } from "./analytics";

interface Captured {
	distinctId?: string;
	event: string;
	properties?: Record<string, unknown>;
}

const h = vi.hoisted(() => ({
	captured: [] as Captured[],
	/** What the words check says. */
	check: { kind: "pass" } as { kind: string },
	/** PostHog is down. */
	down: false,
}));

vi.mock("../posthog", () => ({
	posthog: {
		capture: (_ctx: unknown, args: Captured) => {
			if (h.down) {
				return Promise.reject(new Error("posthog down"));
			}
			h.captured.push(args);
			return Promise.resolve();
		},
	},
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async () => h.check,
}));
vi.mock("../ai/pieces/provider", async (orig) => ({
	...(await orig<typeof import("../ai/pieces/provider")>()),
	composePiece: async (job: { lengthS: number }) => ({
		audio: new Uint8Array(10),
		c2pa: true,
		durationMs: job.lengthS * 1000,
		modelId: "music_v2_5",
		songMetadata: {
			genres: [],
			languages: [],
			title: "Morning Glass",
		},
	}),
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
	sendPushToProfile: async () => 1,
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
	h.down = false;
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

describe("generate and what comes of it", () => {
	it("starts, makes and tells: started, ready and the push", async () => {
		const user = await maker();
		expect(
			(
				await generate(user, {
					composed: { editedDescription: true, lyricsDrafted: true },
					lyrics: LYRICS,
				})
			).outcome
		).toBe("started");
		await makeAll(user);

		expectAllowlisted();
		expectNothingWritten();
	});

	it("a repeated tap starts nothing twice", async () => {
		const user = await maker();
		const requestId = crypto.randomUUID();
		await generate(user, { requestId });
		await generate(user, { requestId });
		expect(named("piece_started")).toHaveLength(1);
		expect(named("piece_blocked")).toEqual([]);
	});

	it("a crisis never reaches PostHog", async () => {
		const user = await maker();
		h.check = { kind: "crisis" };
		expect((await generate(user)).outcome).toBe("crisis");
		expect(h.captured).toEqual([]);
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
		expect(named("piece_renamed")).toHaveLength(1);
		expect(named("piece_deleted")).toHaveLength(1);
		expect(JSON.stringify(h.captured)).not.toContain("For Ama");
		expectAllowlisted();
	});
});
