// @vitest-environment edge-runtime
/**
 * "Your pieces" back to the maker's first piece, through
 * `pieces.pieces.{minePage,mine,card}` over rows seeded as generate leaves
 * them. Failure modes: a piece past the newest 50 can't be reached; failed
 * or refused cards are listed, or hide a piece behind them; a page repeats
 * or skips a piece; someone else's pieces are listed; the player's card
 * comes back for someone else's piece or one not ready; `mine` changes
 * under a shipped build.
 */
import { describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { cancelWelcome } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import {
	aggregatesMock,
	posthogMock,
	ragMock,
	rateLimiterMock,
	revenuecatMock,
} from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../posthog", () => posthogMock());
vi.mock("../rag", () => ragMock());
vi.mock("../lib/rateLimits", async (orig) => ({
	...(await orig<typeof import("../lib/rateLimits")>()),
	...rateLimiterMock(),
}));
vi.mock("../revenuecat", () => revenuecatMock(() => false));

// Wednesday 2026-10-21, noon UTC.
const MID_OCT = Date.UTC(2026, 9, 21, 12);
const MINUTE_MS = 60_000;
/** What `mine` reads: the newest rows, failed and refused ones counted. */
const MINE_ROWS = 50;
const PAGE = 20;

type State = Doc<"pieces">["state"];

async function maker(n = 1, root?: SeededUser["root"]) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	return user;
}

/** One row per state, oldest first, a minute apart; their ids in that order. */
const seed = (user: SeededUser, states: State[]) =>
	user.root.run(async (ctx) => {
		const ids: Id<"pieces">[] = [];
		for (const [i, state] of states.entries()) {
			ids.push(
				await ctx.db.insert("pieces", {
					description: `piece ${i}`,
					emotionalProfileId: user.profileId,
					instrumental: true,
					lengthS: 60,
					modelId: "music_v2_5",
					origin: "make",
					price: 100,
					requestedAt: MID_OCT + i * MINUTE_MS,
					requestId: `seed-${i}`,
					state,
				})
			);
		}
		return ids;
	});

/** Every page of `minePage`, as the app asks for them. */
async function allPages(user: SeededUser) {
	const pages: Id<"pieces">[][] = [];
	let cursor: string | null = null;
	for (;;) {
		const result: {
			continueCursor: string;
			isDone: boolean;
			page: { _id: Id<"pieces"> }[];
		} = await user.t.query(api.pieces.pieces.minePage, {
			paginationOpts: { cursor, numItems: PAGE },
		});
		pages.push(result.page.map((p) => p._id));
		if (result.isDone) {
			return pages;
		}
		cursor = result.continueCursor;
	}
}

describe("Your pieces, a page at a time", () => {
	it("reaches every piece, newest first, past the newest 50", async () => {
		const user = await maker();
		const ids = await seed(user, new Array<State>(60).fill("ready"));

		const pages = await allPages(user);

		expect(pages.flat()).toEqual([...ids].reverse());
		expect(pages[0]).toHaveLength(PAGE);
		// What a shipped build still gets: the newest 50 and no more.
		const mine = await user.t.query(api.pieces.pieces.mine, {});
		expect(mine.map((p) => p._id)).toEqual(
			[...ids].reverse().slice(0, MINE_ROWS)
		);
	});

	it("never lists a failed or refused card, and none hides a piece behind it", async () => {
		const user = await maker();
		// Ten ready pieces, then fifty cards that didn't come through.
		const cleared = Array.from({ length: MINE_ROWS }, (_, i) =>
			i % 2 === 0 ? ("failed" as const) : ("refused" as const)
		);
		const ids = await seed(user, [
			...new Array<State>(10).fill("ready"),
			...cleared,
		]);

		const pages = await allPages(user);

		expect(pages.flat()).toEqual(ids.slice(0, 10).reverse());
		// `mine` loses all ten behind the cards: the bug `minePage` fixes.
		expect(await user.t.query(api.pieces.pieces.mine, {})).toEqual([]);
	});

	it("lists one still on its way, and only the maker's own", async () => {
		const user = await maker();
		const other = await maker(2, user.root);
		await seed(other, ["ready"]);
		const [ready, making, waiting] = await seed(user, [
			"ready",
			"making",
			"waiting",
		]);

		const { page } = await user.t.query(api.pieces.pieces.minePage, {
			paginationOpts: { cursor: null, numItems: PAGE },
		});

		expect(page.map((p) => [p._id, p.state])).toEqual([
			[waiting, "waiting"],
			[making, "making"],
			[ready, "ready"],
		]);
	});
});

describe("a piece's card for the player's menu", () => {
	it("is the maker's ready piece, wherever it sits in the list", async () => {
		const user = await maker();
		const [oldest] = await seed(user, new Array<State>(60).fill("ready"));

		const card = await user.t.query(api.pieces.pieces.card, {
			pieceId: oldest,
		});

		expect(card).toMatchObject({
			_id: oldest,
			description: "piece 0",
			isNew: true,
			state: "ready",
		});
	});

	it("is null for someone else's piece, or one not ready", async () => {
		const user = await maker();
		const other = await maker(2, user.root);
		const [theirs] = await seed(other, ["ready"]);
		const [making, failed] = await seed(user, ["making", "failed"]);

		for (const pieceId of [theirs, making, failed]) {
			expect(
				await user.t.query(api.pieces.pieces.card, { pieceId })
			).toBeNull();
		}
	});
});
