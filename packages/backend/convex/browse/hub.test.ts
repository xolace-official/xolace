// @vitest-environment edge-runtime
/**
 * The Browse hub's New shelf and hero (#338), pinned as they behave: the
 * pool (fresh tracks by `newUntil`, topped up with the newest active ones,
 * at most 12), its daily rotation, the `hour` clock for `newUntil`, and the
 * hero's fallback. R2 URL minting is faked at the `r2` seam.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	asNewUser,
	asUnauthed,
	asUser,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

const NOT_AUTHENTICATED = /Not authenticated/;

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../ai/paths/audioTracks", () => ({
	r2: { getUrl: async (key: string) => `https://r2.test/${key}` },
}));
afterEach(() => vi.restoreAllMocks());

type Track = Omit<Doc<"audio_tracks">, "_id" | "_creationTime">;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** Still fresh whatever the real clock says. */
const FAR_FUTURE = Date.UTC(2100, 0, 1);

const track = (
	slug: string,
	extra: Partial<Track> = {},
	family: Track["family"] = "support"
): Track => ({
	active: true,
	durationSec: 60,
	family,
	key: `${family}/${slug}.m4a`,
	sha256: slug,
	slug,
	sourceTags: [],
	tags: [],
	thumbKey: `thumb/${slug}.webp`,
	thumbSha256: slug,
	title: slug,
	topic: family === "music" ? "music_topic_sleep" : "audio_topic_sleep",
	...(family === "music"
		? {
				licence: {
					acquiredAt: 0,
					artist: "Artist",
					attributionRequired: true,
					attributionText: "Music by Artist",
					licenceName: "Pixabay",
					licenceUrl: "https://pixabay.com/service/license-summary/",
					source: "Pixabay",
					sourceUrl: "https://pixabay.com",
				},
			}
		: { narrators: ["Sage"] }),
	...extra,
});

/** Inserted in order, so each row's `_creationTime` is newer than the last. */
async function seed(user: SeededUser, tracks: Track[]) {
	await user.root.run(async (ctx) => {
		for (const t of tracks) {
			await ctx.db.insert("audio_tracks", t);
		}
	});
}

const shelf = async (
	user: SeededUser,
	args: { day?: number; hour?: number } = {}
) => (await user.t.query(api.browse.hub.getNewShelf, args)).map((t) => t.slug);

/** Five fresh tracks; f1's window ends last, so it leads the pool. */
const fiveFresh = () =>
	[1, 2, 3, 4, 5].map((n) =>
		track(`f${n}`, { newUntil: FAR_FUTURE - n * HOUR_MS })
	);

describe("browse.hub.getNewShelf", () => {
	it("puts fresh tracks first, newest window first, then the newest active ones", async () => {
		const user = await asNewUser();
		await seed(user, [
			track("r1"),
			track("f-late", { newUntil: FAR_FUTURE }),
			track("f-early", { newUntil: FAR_FUTURE - DAY_MS }),
			track("retired", { active: false, newUntil: FAR_FUTURE }),
			track("expired", { newUntil: 1 }),
			track("r2"),
		]);

		expect(await shelf(user)).toEqual(["f-late", "f-early", "r2", "expired"]);
	});

	it("rotates the pool one step per day, and leaves it unrotated without a day", async () => {
		const user = await asNewUser();
		await seed(user, fiveFresh());

		// Pool [f1..f5]: the offset is `day % 5`.
		expect(await shelf(user)).toEqual(["f1", "f2", "f3", "f4"]);
		expect(await shelf(user, { day: 20_400 })).toEqual([
			"f1",
			"f2",
			"f3",
			"f4",
		]);
		expect(await shelf(user, { day: 20_402 })).toEqual([
			"f3",
			"f4",
			"f5",
			"f1",
		]);
		expect(await shelf(user, { day: 20_403 })).toEqual([
			"f4",
			"f5",
			"f1",
			"f2",
		]);
		expect(await shelf(user, { day: 20_405 })).toEqual([
			"f1",
			"f2",
			"f3",
			"f4",
		]);
	});
});

describe("browse.hub.getFeatured", () => {
	it("returns the featured active track over fresher ones", async () => {
		const user = await asNewUser();
		await seed(user, [
			track("picked", { featured: true }, "music"),
			track("fresh", { newUntil: FAR_FUTURE }),
		]);

		const hero = await user.t.query(api.browse.hub.getFeatured, {});
		expect(hero && { ...hero, _id: undefined }).toEqual({
			_id: undefined,
			attribution: "Music by Artist",
			family: "music",
			slug: "picked",
			thumbUrl: "https://r2.test/thumb/picked.webp",
			title: "picked",
		});
	});

	it("falls back to the head of the New pool when no active track is featured", async () => {
		const user = await asNewUser();
		await seed(user, [
			track("retired-pick", { active: false, featured: true }),
			track("fresh", { newUntil: FAR_FUTURE }),
			track("newest"),
		]);
		expect((await user.t.query(api.browse.hub.getFeatured, {}))?.slug).toBe(
			"fresh"
		);
	});
});

describe("browse.hub access", () => {
	it("needs only a sign-in, not a users row", async () => {
		const root = asUnauthed();
		await root.run(async (ctx) => {
			await ctx.db.insert("audio_tracks", track("a"));
		});

		expect(
			(await asUser(1, root).query(api.browse.hub.getNewShelf, {})).map(
				(t) => t.slug
			)
		).toEqual(["a"]);
		await expect(root.query(api.browse.hub.getFeatured, {})).rejects.toThrow(
			NOT_AUTHENTICATED
		);
	});
});
