// @vitest-environment edge-runtime
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { asNewUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";
import { trackSearchTextOf } from "./searchText";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock());
vi.mock("../ai/paths/audioTracks", () => ({
	r2: { getUrl: async (key: string) => `https://r2.test/${key}` },
}));
afterEach(() => vi.restoreAllMocks());

type Entry = Omit<Doc<"library_entries">, "_id" | "_creationTime">;

const entry = (slug: string, searchText: string, active = true): Entry => ({
	active,
	dek: `Dek ${slug}`,
	kind: "advice",
	lastReviewedAt: 1,
	primarySubject: "anxiety",
	readMin: 4,
	reuse: "adapted",
	searchText,
	slug,
	title: `Title ${slug}`,
});

describe("library.search.searchEntries", () => {
	it("returns matching active entries as cards and never a retired one", async () => {
		const user = await asNewUser();
		await user.root.run(async (ctx) => {
			await ctx.db.insert(
				"library_entries",
				entry("live", "exam nerves self doubt")
			);
			await ctx.db.insert(
				"library_entries",
				entry("retired", "exam panic self doubt", false)
			);
			await ctx.db.insert(
				"library_entries",
				entry("other", "grief after a loss")
			);
		});

		const hits = await user.t.query(api.library.search.searchEntries, {
			query: "Self-Doubt",
		});
		expect(hits.map((h) => h.slug)).toEqual(["live"]);
		expect(hits[0]).toMatchObject({ saved: false, views: 0 });
	});
});

type Track = Omit<Doc<"audio_tracks">, "_id" | "_creationTime">;

const track = (
	slug: string,
	family: Track["family"],
	extra: Partial<Track> = {}
): Track => {
	const t: Track = {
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
		title: `Track ${slug}`,
		topic: `${family === "music" ? "music" : "audio"}_topic_sadness`,
		...extra,
	};
	return { ...t, searchText: trackSearchTextOf(t) };
};

describe("library.search.searchCatalogue", () => {
	it("flags a crisis-term query for the Need someone now? row and still returns its results", async () => {
		const user = await asNewUser();
		await user.root.run(async (ctx) => {
			await ctx.db.insert(
				"audio_tracks",
				track("m", "music", { sourceTags: ["hurt", "myself"] })
			);
		});
		const r = await user.t.query(api.library.search.searchCatalogue, {
			query: "Hurt  MYSELF",
		});
		expect(r.needSomeone).toBe(true);
		expect(r.music.map((t) => t.slug)).toEqual(["m"]);
		expect(
			(
				await user.t.query(api.library.search.searchCatalogue, {
					query: "self-harm",
				})
			).needSomeone
		).toBe(true);
		expect(
			(
				await user.t.query(api.library.search.searchCatalogue, {
					query: "suicidal",
				})
			).needSomeone
		).toBe(true);
		for (const query of ["suicide?", "i want to die.", "kms"]) {
			expect(
				(await user.t.query(api.library.search.searchCatalogue, { query }))
					.needSomeone
			).toBe(true);
		}
	});
});
