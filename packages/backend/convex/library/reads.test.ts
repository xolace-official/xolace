// @vitest-environment edge-runtime
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock());
vi.mock("../ai/paths/audioTracks", () => ({
	r2: { getUrl: async (key: string) => `https://r2.test/${key}` },
}));
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

type EntryId = Id<"library_entries">;
type Read = Omit<
	Doc<"library_reads">,
	"_id" | "_creationTime" | "emotionalProfileId" | "entryId"
>;

const PAGE = { cursor: null, numItems: 20 };

const seedEntries = (user: SeededUser, slugs: string[], active = true) =>
	user.root.run(async (ctx) => {
		const ids: Record<string, EntryId> = {};
		for (const slug of slugs) {
			ids[slug] = await ctx.db.insert("library_entries", {
				active,
				dek: `Dek ${slug}`,
				kind: "advice",
				lastReviewedAt: 1,
				primarySubject: "anxiety",
				readMin: 4,
				reuse: "adapted",
				slug,
				title: `Title ${slug}`,
			});
		}
		return ids;
	});

const insertRead = (user: SeededUser, entryId: EntryId, read: Partial<Read>) =>
	user.root.run((ctx) =>
		ctx.db.insert("library_reads", {
			emotionalProfileId: user.profileId,
			entryId,
			helped: false,
			saved: false,
			...read,
		})
	);

const save = (user: SeededUser, entryId: EntryId, saved = true) =>
	user.t.mutation(api.library.reads.record, { entryId, saved });

const savedSlugs = async (user: SeededUser) =>
	(
		await user.t.query(api.library.reads.listSaved, { paginationOpts: PAGE })
	).page.map((i) => i.slug);

describe("library.reads.listSaved", () => {
	it("requires sign-in", async () => {
		await expect(
			asUnauthed().query(api.library.reads.listSaved, { paginationOpts: PAGE })
		).rejects.toThrow();
	});

	it("shows each reader only their own saves", async () => {
		const one = await asNewUser(1);
		const two = await asNewUser(2, one.root);
		const ids = await seedEntries(one, ["mine", "theirs"]);
		await save(one, ids.mine);
		await save(two, ids.theirs);

		expect(await savedSlugs(one)).toEqual(["mine"]);
		expect(await savedSlugs(two)).toEqual(["theirs"]);
	});
});

describe("the read mark on entry cards", () => {
	it("keeps every field old clients read, and adds only finished and position", async () => {
		const user = await asNewUser();
		const ids = await seedEntries(user, ["partway"]);
		await insertRead(user, ids.partway, { position: 0.4, saved: true });

		const [item] = await user.t.query(api.library.entries.listEntries, {});
		expect(Object.keys(item).sort()).toEqual(
			[
				"_id",
				"dek",
				"kind",
				"primarySubject",
				"readMin",
				"saved",
				"slug",
				"title",
				"views",
				"finished",
				"position",
			].sort()
		);
		expect(
			await user.t.query(api.library.reads.getReaderState, {
				entryId: ids.partway,
			})
		).toEqual({
			finished: false,
			helped: false,
			helpedCount: null,
			position: 0.4,
			saved: true,
		});
	});
});

describe("migrations:backfillLibrarySavedAt", () => {
	it("dates saved rows that have no savedAt from their creation, and nothing else", async () => {
		vi.useFakeTimers({ now: Date.UTC(2026, 6, 1), toFake: ["Date"] });
		const user = await asNewUser();
		const ids = await seedEntries(user, ["undated", "dated", "unsaved"]);
		const undated = await insertRead(user, ids.undated, {
			lastReadAt: Date.now() + 1000,
			saved: true,
			viewedAt: Date.now() + 500,
		});
		const dated = await insertRead(user, ids.dated, {
			saved: true,
			savedAt: 7,
		});
		const unsaved = await insertRead(user, ids.unsaved, {});

		await user.root.mutation(internal.migrations.backfillLibrarySavedAt, {
			batchSize: 100,
			cursor: null,
			dryRun: false,
			oneBatchOnly: true,
		});

		const rows = await user.root.run(async (ctx) => ({
			dated: await ctx.db.get("library_reads", dated),
			undated: await ctx.db.get("library_reads", undated),
			unsaved: await ctx.db.get("library_reads", unsaved),
		}));
		expect(rows.undated?.savedAt).toBe(rows.undated?._creationTime);
		expect(rows.dated?.savedAt).toBe(7);
		expect(rows.unsaved?.savedAt).toBeUndefined();
	});
});
