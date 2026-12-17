// @vitest-environment edge-runtime
/**
 * Staff pausing Make (#1003): the switch and the monthly ceiling, through
 * `pieces.make.generate`, `pieces.pause.isPaused` and the admin settings,
 * with the fake music provider standing in for ElevenLabs. Failure modes:
 * a tap while paused holds credits or spends a words check; a piece already
 * making when the pause comes is stranded or never charged; the ceiling
 * forgets held pieces, or keeps failed and refused ones; it pauses at 3
 * minutes left instead of under 3; two taps at the ceiling both pass; last
 * month's pieces count against this month; a non-admin reads or changes the
 * settings; the ceiling is removed or set to nonsense.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import rateLimiterSchema from "../../node_modules/@convex-dev/rate-limiter/src/component/schema";
import { api } from "../_generated/api";
import { cancelWelcome } from "../test/fixtures.helpers";
import {
	asAdmin,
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
const check = vi.hoisted(() => ({ calls: 0 }));
vi.mock("../ai/pieces/check", () => ({
	checkPieceWords: () => {
		check.calls += 1;
		return Promise.resolve({ kind: "pass" });
	},
}));
vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../revenuecat", () => revenuecatMock(() => false));

const rateLimiterModules = import.meta.glob(
	"../../node_modules/@convex-dev/rate-limiter/src/component/**/*.ts"
);

// Wednesday 2026-10-21, noon UTC.
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const SECOND = 1000;

beforeEach(() => {
	check.calls = 0;
	vi.useFakeTimers();
	vi.setSystemTime(MID_OCT);
	vi.stubEnv("PIECES_FAKE_MUSIC", "1");
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
});

/** A backend with the rate limiter mounted, for the words checks. */
function backend() {
	const root = asUnauthed();
	root.registerComponent("rateLimiter", rateLimiterSchema, rateLimiterModules);
	return root;
}

/** A maker with 500 purchased credits beside the free 300. */
async function maker(root: ReturnType<typeof backend>, n = 1) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	await user.root.finishAllScheduledFunctions(vi.runAllTimers);
	vi.setSystemTime(MID_OCT);
	const { grantGoodwill } = await import("../credits/credits");
	await user.root.run((ctx) =>
		grantGoodwill(ctx, {
			credits: 500,
			grantId: crypto.randomUUID(),
			profileId: user.profileId,
		})
	);
	return user;
}

const PRICE_PER_MINUTE = 100;

const generate = (
	user: SeededUser,
	lengthS = 30,
	words = "soft rain on a window, slow piano"
) =>
	user.t.action(api.pieces.make.generate, {
		description: words,
		lengthS,
		price: (lengthS * PRICE_PER_MINUTE) / 60,
		requestId: crypto.randomUUID(),
	});

const thread = (user: SeededUser) => user.t.query(api.pieces.pieces.thread, {});

const balance = (user: SeededUser) =>
	user.t.query(api.credits.balance.mine, { now: Date.now() });

/** Lets every piece under way be made, a second of the fake's 6 at a time. */
async function makeNow(...users: SeededUser[]) {
	await vi.waitFor(
		async () => {
			await vi.advanceTimersByTimeAsync(SECOND);
			for (const user of users) {
				const making = (await thread(user)).some(
					(p) => p.state === "waiting" || p.state === "making"
				);
				expect(making).toBe(false);
			}
		},
		{ interval: 5, timeout: 4000 }
	);
}

const admin = (root: ReturnType<typeof backend>) => asAdmin(9, root);

describe("the Make switch (#1003)", () => {
	it("pauses generate for everyone, holding nothing and checking no words", async () => {
		const root = backend();
		const user = await maker(root);
		expect(
			await user.t.query(api.pieces.pause.isPaused, { now: Date.now() })
		).toBe(false);
		const before = await balance(user);

		await admin(root).mutation(api.admin.makeSettings.setOn, { on: false });

		expect(
			await user.t.query(api.pieces.pause.isPaused, { now: Date.now() })
		).toBe(true);
		expect(await generate(user)).toEqual({ outcome: "paused" });
		expect(check.calls).toBe(0);
		expect(await thread(user)).toEqual([]);
		expect(await balance(user)).toEqual(before);

		await admin(root).mutation(api.admin.makeSettings.setOn, { on: true });
		expect((await generate(user)).outcome).toBe("started");
	});
});

describe("pieces already held when Make pauses (#1003)", () => {
	it("finish and are charged as usual, waiting ones too", async () => {
		const root = backend();
		// Five slots (#1002): the sixth maker's piece waits for one.
		const makers: SeededUser[] = [];
		for (let n = 1; n <= 6; n++) {
			makers.push(await maker(root, n));
		}
		for (const user of makers) {
			expect((await generate(user)).outcome).toBe("started");
		}
		const last = makers.at(-1) as SeededUser;
		expect((await thread(last))[0]?.state).toBe("waiting");

		await admin(root).mutation(api.admin.makeSettings.setOn, { on: false });
		await makeNow(...makers);

		for (const user of makers) {
			expect((await thread(user)).map((p) => p.state)).toEqual(["ready"]);
			// 300 allotted + 500 purchased, less the 30 s piece's 50.
			expect((await balance(user)).total).toBe(750);
		}
	});
});

const setCeiling = (root: ReturnType<typeof backend>, minutes: number) =>
	admin(root).mutation(api.admin.makeSettings.setCeiling, { minutes });

describe("the monthly ceiling (#1003)", () => {
	it("counts held pieces and pauses under 3 minutes left, not at 3", async () => {
		const root = backend();
		const [a, b, c] = [
			await maker(root, 1),
			await maker(root, 2),
			await maker(root, 3),
		];
		await setCeiling(root, 4);

		expect((await generate(a, 60)).outcome).toBe("started");
		// a's minute is only held, and counts: 3 left, still enough.
		expect(
			await c.t.query(api.pieces.pause.isPaused, { now: Date.now() })
		).toBe(false);
		expect((await generate(b, 180)).outcome).toBe("started");

		expect(
			await c.t.query(api.pieces.pause.isPaused, { now: Date.now() })
		).toBe(true);
		expect(await generate(c, 30)).toEqual({ outcome: "paused" });
		expect(check.calls).toBe(2);

		// Charged, they still count.
		await makeNow(a, b);
		expect(await generate(c, 30)).toEqual({ outcome: "paused" });
	});

	it("gives a failed or refused piece's minutes back", async () => {
		const root = backend();
		const [a, b] = [await maker(root, 1), await maker(root, 2)];
		await setCeiling(root, 3);

		expect((await generate(a, 30, "slow piano fake:fail")).outcome).toBe(
			"started"
		);
		expect(await generate(b, 30)).toEqual({ outcome: "paused" });
		await makeNow(a);
		expect((await thread(a))[0]?.state).toBe("failed");

		expect((await generate(b, 30, "slow piano fake:refuse")).outcome).toBe(
			"started"
		);
		await makeNow(b);
		expect((await thread(b))[0]?.state).toBe("refused");

		expect((await generate(a, 30)).outcome).toBe("started");
	});

	it("lets only one of two taps at the ceiling through", async () => {
		const root = backend();
		const [a, b] = [await maker(root, 1), await maker(root, 2)];
		await setCeiling(root, 3);

		const outcomes = await Promise.allSettled([
			generate(a, 180),
			generate(b, 180),
		]);
		const settled = outcomes.map((o) =>
			o.status === "fulfilled" ? o.value.outcome : "threw"
		);
		expect(settled.filter((o) => o === "started")).toHaveLength(1);
		expect(settled.filter((o) => o === "paused")).toHaveLength(1);
		const held = [...(await thread(a)), ...(await thread(b))];
		expect(held).toHaveLength(1);
	});

	it("starts again with the UTC month", async () => {
		const root = backend();
		const [a, b] = [await maker(root, 1), await maker(root, 2)];
		await setCeiling(root, 3);
		vi.setSystemTime(Date.UTC(2026, 9, 31, 23, 50));

		expect((await generate(a, 180)).outcome).toBe("started");
		await makeNow(a);
		expect(await generate(b, 30)).toEqual({ outcome: "paused" });

		// The app asks with its own clock: the new month reads as open
		// before anyone taps (a query isn't re-run as time passes).
		const nextMonth = Date.UTC(2026, 10, 1, 0, 0, 1);
		const isPaused = (now: number) =>
			b.t.query(api.pieces.pause.isPaused, { now });
		expect(await isPaused(Date.UTC(2026, 9, 31, 23, 55))).toBe(true);
		expect(await isPaused(nextMonth)).toBe(false);

		vi.setSystemTime(nextMonth);
		expect((await generate(b, 30)).outcome).toBe("started");
	});
});
