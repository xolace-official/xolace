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

const MID_OCT = Date.UTC(2026, 9, 21, 12);
const MINUTE_MS = 60_000;
const PAGE = 20;

type State = Doc<"pieces">["state"];

async function maker(n = 1, root?: SeededUser["root"]) {
	const user = await asNewUser(n, root);
	await cancelWelcome(user.root);
	return user;
}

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
