import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api, internal } from "../_generated/api";
import { cancelWelcome } from "../test/fixtures.helpers";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../ai/paths/audioTracks", async (orig) => ({
	...(await orig<typeof import("../ai/paths/audioTracks")>()),
	r2: {
		deleteObject: () => Promise.resolve(),
		getUrl: async (key: string) => `https://r2.test/${key}`,
		store: async (_ctx: unknown, _bytes: Uint8Array, opts: { key: string }) =>
			opts.key,
	},
}));
const check = vi.hoisted(() => ({
	calls: 0,
	during: null as null | (() => Promise<unknown>),
	kind: "pass" as "pass" | "content",
}));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: async () => {
		check.calls += 1;
		await check.during?.();
		return { kind: check.kind };
	},
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../revenuecat", () => revenuecatMock(() => false));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

const MID_OCT = Date.UTC(2026, 9, 21, 12);

beforeEach(() => {
	check.calls = 0;
	check.during = null;
	check.kind = "pass";
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("PIECES_FAKE_MUSIC", "1");
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

function backend() {
	const root = asUnauthed();
	root.registerComponent("rateLimiter", rateLimiterSchema, rateLimiterModules);
	return root;
}

async function maker(credits = 0, n = 1, root = backend()) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	vi.setSystemTime(MID_OCT);
	if (credits > 0) {
		const { grantGoodwill } = await import("../credits/credits");
		await user.root.run((ctx) =>
			grantGoodwill(ctx, {
				credits,
				grantId: crypto.randomUUID(),
				profileId: user.profileId,
			})
		);
	}
	return user;
}

const generate = (
	user: SeededUser,
	words = "soft rain on a window, slow piano"
) =>
	user.t.action(api.pieces.make.generate, {
		description: words,
		lengthS: 30,
		price: 50,
		requestId: crypto.randomUUID(),
	});

const SECOND = 1000;

const thread = (user: SeededUser) => user.t.query(api.pieces.pieces.thread, {});

const isMaking = async (user: SeededUser) =>
	(await thread(user)).some(
		(p) => p.state === "waiting" || p.state === "making"
	);

async function makeNow(user: SeededUser) {
	await vi.waitFor(
		async () => {
			await vi.advanceTimersByTimeAsync(SECOND);
			expect(await isMaking(user)).toBe(false);
		},
		{ interval: 5, timeout: 4000 }
	);
}

async function makeMany(user: SeededUser, n: number, words?: string) {
	for (let i = 0; i < n; i++) {
		expect((await generate(user, words)).outcome).toBe("started");
		await makeNow(user);
	}
}

describe("ten pieces a day (#1002)", () => {
	it("starts ten pieces in a day and turns the eleventh away, holding nothing", async () => {
		const user = await maker(500);
		await makeMany(user, 10);
		expect(await generate(user)).toEqual({ outcome: "limit" });
		expect(check.calls).toBe(10);
	});

	it("keeps counting a piece the maker deleted, so deleting never frees a slot", async () => {
		const user = await maker(500);
		await makeMany(user, 10);
		const [newest] = await thread(user);
		await user.t.mutation(api.pieces.pieces.remove, { pieceId: newest._id });
		expect(await generate(user)).toEqual({ outcome: "limit" });
	});
});

describe("the sweep and the queue (#1002)", () => {
	const MINUTE = 60 * SECOND;
	const stateOf = async (user: SeededUser) => (await thread(user))[0]?.state;

	const killMakings = (root: SeededUser["root"]) =>
		root.run(async (ctx) => {
			for (const job of await ctx.db.system
				.query("_scheduled_functions")
				.collect()) {
				if (job.name.includes("pieces/making")) {
					await ctx.scheduler.cancel(job._id);
				}
			}
		});

	it("counts a queued piece's deadline from when its making started, not from the tap", async () => {
		const root = backend();
		const makers: SeededUser[] = [];
		for (let n = 1; n <= 6; n++) {
			makers.push(await maker(0, n, root));
		}
		for (const user of makers) {
			await generate(user);
		}
		await killMakings(root);
		const queued = makers[5] as SeededUser;
		expect(await stateOf(queued)).toBe("waiting");

		vi.advanceTimersByTime(7 * MINUTE);
		await root.mutation(internal.pieces.failure.sweep, {});
		expect(await stateOf(makers[0] as SeededUser)).toBe("failed");
		expect(await stateOf(queued)).toBe("making");
		await killMakings(root);

		vi.advanceTimersByTime(5 * MINUTE);
		await root.mutation(internal.pieces.failure.sweep, {});
		expect(await stateOf(queued)).toBe("making");

		vi.advanceTimersByTime(2 * MINUTE);
		await root.mutation(internal.pieces.failure.sweep, {});
		expect(await stateOf(queued)).toBe("failed");
	});
});

describe("pieces and talk share the one balance (#1002)", () => {
	const startTalk = (user: SeededUser) =>
		user.t.mutation(internal.talk.session.start, {
			secret: crypto.randomUUID(),
			startedAt: Date.now(),
		});

	it("leaves a piece only what a talk doesn't hold, and holds nothing", async () => {
		const user = await maker();
		await startTalk(user);
		expect(await generate(user)).toEqual({
			outcome: "short",
			price: 50,
			total: 0,
		});
		expect(check.calls).toBe(0);
	});

	it("turns a piece away, holding nothing, when a talk takes the credits while its words are checked", async () => {
		const user = await maker();
		check.during = () => startTalk(user);
		expect(await generate(user)).toEqual({
			outcome: "short",
			price: 50,
			total: 0,
		});
		expect(await thread(user)).toEqual([]);
	});
});
