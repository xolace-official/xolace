// @vitest-environment edge-runtime
/**
 * A maker keeping their pieces (#1007): rename, delete and Make again,
 * through `pieces.pieces.{rename,remove,minePage,thread,listen}` and
 * `pieces.make.generate`, with ElevenLabs faked at `fetch` and R2 in
 * memory. Failure modes: a title past 60 characters, a blank one, or
 * someone else's piece gets renamed; a rename loses what ElevenLabs
 * returned; a piece still being made, or someone else's, gets deleted;
 * deleting leaves its audio in R2, gives credits back or drops the
 * activity line; a remade piece costs less, skips the caps or the words
 * check, or loses `madeFrom`; deleting one piece touches the other.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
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
const check = vi.hoisted(() => ({ seen: [] as string[][] }));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async (parts: string[]) => {
		check.seen.push(parts);
		return { kind: "pass" };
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
/** A free user's monthly allotment. */
const FREE = 300;
const DESCRIPTION = "soft rain on a window, slow piano";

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

/** What ElevenLabs returned: its own title and plan, never the maker's. */
const RETURNED = {
	composition_plan: {
		negative_global_styles: [],
		positive_global_styles: ["ambient"],
		sections: [],
	},
	song_metadata: {
		description: "A warm ambient piece",
		genres: ["ambient"],
		is_explicit: false,
		languages: [],
		title: "Morning Glass",
	},
};

type Body = {
	music_length_ms?: number;
	composition_plan?: { chunks: { duration_ms: number }[] };
};

beforeEach(() => {
	bucket.clear();
	check.seen = [];
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("ELEVENLABS_MUSIC_API_KEY", "key");
	vi.stubGlobal(
		"fetch",
		vi.fn(async (url: string, init: RequestInit) => {
			if (url.includes("/v1/music/plan")) {
				return new Response(JSON.stringify({ chunks: [] }));
			}
			const body = JSON.parse(String(init.body)) as Body;
			const asked =
				body.composition_plan?.chunks.reduce((s, c) => s + c.duration_ms, 0) ??
				body.music_length_ms ??
				0;
			return detailed(RETURNED, asked);
		})
	);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.unstubAllEnvs();
});

async function maker(n = 1, root?: SeededUser["root"]) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	return user;
}

const total = async (user: SeededUser) =>
	(await user.t.query(api.credits.balance.mine, { now: Date.now() })).total;

const generate = (user: SeededUser, extra: { madeFrom?: Id<"pieces"> } = {}) =>
	user.t.action(api.pieces.make.generate, {
		description: DESCRIPTION,
		lengthS: 60,
		price: 100,
		requestId: crypto.randomUUID(),
		...extra,
	});

const makeAll = (user: SeededUser) =>
	user.root.finishAllScheduledFunctions(vi.runAllTimers);

/** A piece made and ready. */
async function readyPiece(
	user: SeededUser,
	extra: { madeFrom?: Id<"pieces"> } = {}
) {
	const started = await generate(user, extra);
	if (started.outcome !== "started") {
		throw new Error(`expected a start, got ${started.outcome}`);
	}
	await makeAll(user);
	return started.pieceId;
}

const mine = yourPieces;

const row = (user: SeededUser, pieceId: Id<"pieces">) =>
	user.root.run((ctx) => ctx.db.get("pieces", pieceId));

describe("renaming a piece (#1007)", () => {
	it("gives the piece the maker's title everywhere it shows, trimmed", async () => {
		const user = await maker();
		const pieceId = await readyPiece(user);

		await user.t.mutation(api.pieces.pieces.rename, {
			pieceId,
			title: "  Rain for Sunday  ",
		});

		expect((await mine(user))[0]?.title).toBe("Rain for Sunday");
		const listened = await user.t.query(api.pieces.pieces.listen, { pieceId });
		expect(listened?.title).toBe("Rain for Sunday");
	});

	it("takes 60 characters, refuses 61 or a blank one, and keeps ElevenLabs' title", async () => {
		const user = await maker();
		const pieceId = await readyPiece(user);
		const sixty = "a".repeat(60);

		await user.t.mutation(api.pieces.pieces.rename, { pieceId, title: sixty });
		for (const title of ["a".repeat(61), "   "]) {
			await expect(
				user.t.mutation(api.pieces.pieces.rename, { pieceId, title })
			).rejects.toThrow(/up to 60 characters/);
		}

		expect((await mine(user))[0]?.title).toBe(sixty);
		expect((await row(user, pieceId))?.title).toBe("Morning Glass");
	});

	it("counts characters as the app's field does: 60 emoji fit", async () => {
		const user = await maker();
		const pieceId = await readyPiece(user);
		const emoji = "🌧".repeat(60);

		await user.t.mutation(api.pieces.pieces.rename, { pieceId, title: emoji });

		expect((await mine(user))[0]?.title).toBe(emoji);
	});

	it("leaves someone else's piece, and one still being made, as they were", async () => {
		const user = await maker(1);
		const other = await maker(2, user.root);
		const theirs = await readyPiece(other);
		const started = await generate(user);
		if (started.outcome !== "started") {
			throw new Error("expected a start");
		}

		await user.t.mutation(api.pieces.pieces.rename, {
			pieceId: theirs,
			title: "Mine now",
		});
		await user.t.mutation(api.pieces.pieces.rename, {
			pieceId: started.pieceId,
			title: "Too soon",
		});

		expect((await mine(other))[0]?.title).toBe("Morning Glass");
		expect((await row(user, started.pieceId))?.renamedTitle).toBeUndefined();
	});
});

describe("deleting a piece (#1007)", () => {
	it("removes a ready piece and its audio, gives nothing back, and keeps the activity line unlinked", async () => {
		const user = await maker();
		const pieceId = await readyPiece(user);
		const audioKey = (await row(user, pieceId))?.audioKey;
		expect(audioKey && bucket.has(audioKey)).toBe(true);
		const linked = await user.t.query(api.credits.activity.mine, {});
		expect(linked.find((e) => e.kind === "piece")?.pieceId).toBe(pieceId);

		await user.t.mutation(api.pieces.pieces.remove, { pieceId });

		expect(await row(user, pieceId)).toBeNull();
		expect(bucket.size).toBe(0);
		expect(await mine(user)).toEqual([]);
		expect(await total(user)).toBe(FREE - 100);
		const activity = await user.t.query(api.credits.activity.mine, {});
		const line = activity.find((e) => e.kind === "piece");
		expect(line?.credits).toBe(-100);
		expect(line?.pieceId).toBeUndefined();
	});

	it("leaves a piece still being made, and someone else's, where they are", async () => {
		const user = await maker(1);
		const other = await maker(2, user.root);
		const theirs = await readyPiece(other);
		const started = await generate(user);
		if (started.outcome !== "started") {
			throw new Error("expected a start");
		}

		await user.t.mutation(api.pieces.pieces.remove, {
			pieceId: started.pieceId,
		});
		await user.t.mutation(api.pieces.pieces.remove, { pieceId: theirs });

		expect((await row(user, started.pieceId))?.state).toBe("making");
		expect(await row(other, theirs)).not.toBeNull();
		await makeAll(user);
		expect((await row(user, started.pieceId))?.state).toBe("ready");
	});
});

describe("Make again (#1007)", () => {
	it("makes a piece of its own at the full price, words checked, linked back by madeFrom", async () => {
		const user = await maker();
		const first = await readyPiece(user);
		check.seen = [];

		const again = await readyPiece(user, { madeFrom: first });

		expect(again).not.toBe(first);
		expect(check.seen).toEqual([[DESCRIPTION]]);
		expect(await total(user)).toBe(FREE - 200);
		const remade = await row(user, again);
		expect(remade).toMatchObject({
			madeFrom: first,
			origin: "make",
			price: 100,
			state: "ready",
		});
		expect((await mine(user)).map((p) => p._id)).toEqual([again, first]);
	});

	it("deleting either piece never touches the other", async () => {
		const user = await maker();
		const first = await readyPiece(user);
		const again = await readyPiece(user, { madeFrom: first });
		const secondAudio = (await row(user, again))?.audioKey;

		await user.t.mutation(api.pieces.pieces.remove, { pieceId: first });

		expect((await row(user, again))?.state).toBe("ready");
		expect(secondAudio && bucket.has(secondAudio)).toBe(true);

		const third = await readyPiece(user, { madeFrom: again });
		await user.t.mutation(api.pieces.pieces.remove, { pieceId: third });
		expect((await row(user, again))?.state).toBe("ready");
	});

	it("keeps no madeFrom pointing at someone else's piece", async () => {
		const user = await maker(1);
		const other = await maker(2, user.root);
		const theirs = await readyPiece(other);

		const mineAgain = await readyPiece(user, { madeFrom: theirs });

		expect((await row(user, mineAgain))?.madeFrom).toBeUndefined();
	});
});

describe("what Make again puts back (#1007)", () => {
	const PLAN = {
		sections: [
			{ name: "Intro", styles: ["soft piano"], weight: 1 },
			{ lines: "Rain on the glass", name: "Verse", styles: [], weight: 2 },
		],
		styles: ["warm"],
	};

	it("a ready card carries the words, lyrics and plan the maker asked for, never ElevenLabs' plan or title", async () => {
		const user = await maker();
		const started = await user.t.action(api.pieces.make.generate, {
			description: DESCRIPTION,
			lengthS: 120,
			price: 200,
			requestId: crypto.randomUUID(),
			sections: PLAN,
		});
		if (started.outcome !== "started") {
			throw new Error("expected a start");
		}
		await makeAll(user);
		await user.t.mutation(api.pieces.pieces.rename, {
			pieceId: started.pieceId,
			title: "Sunday",
		});

		const [card] = await mine(user);
		expect(card).toMatchObject({
			description: DESCRIPTION,
			lengthS: 120,
			lyrics: "Rain on the glass",
			sections: PLAN,
			state: "ready",
			title: "Sunday",
		});
		expect(JSON.stringify(card)).not.toContain("Morning Glass");
		const [threaded] = await user.t.query(api.pieces.pieces.thread, {});
		expect(threaded).toEqual(card);
	});

	it("an instrumental's card carries no lyrics", async () => {
		const user = await maker();
		await readyPiece(user);

		const [card] = await mine(user);
		expect(card).toMatchObject({ description: DESCRIPTION, lengthS: 60 });
		expect(card && "lyrics" in card).toBe(false);
		expect(card && "sections" in card).toBe(false);
	});
});
