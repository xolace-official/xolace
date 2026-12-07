// @vitest-environment edge-runtime
/**
 * The quote backgrounds catalogue (B18).
 *
 * Failure modes:
 *  1. The sheet gets backgrounds out of order, retired ones, or a loop with
 *     nothing to play (no video or poster yet, or a deleted blob).
 *  2. A re-run of the upload script duplicates a row, erases a file it
 *     didn't send, or leaves a replaced blob behind.
 *  3. A still is given hosted media, or a typo'd key or bad hash lands.
 *  4. Signed out, the list answers.
 */
import { describe, expect, it, vi } from "vitest";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { expectCode } from "../test/fixtures.helpers";
import { asNewUser, asUnauthed } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());

type T = ReturnType<typeof asUnauthed>;

const SHA = (c: string) => c.repeat(64);

const store = (t: T, type: string): Promise<Id<"_storage">> =>
	t.run((ctx) => ctx.storage.store(new Blob([type], { type })));

const still = (key: string, order: number, plus = false) => ({
	active: true,
	ink: "light" as const,
	key,
	kind: "still" as const,
	name: key,
	order,
	plus,
});

async function loopFiles(t: T, sha = "a") {
	return {
		audio: { sha256: SHA(sha), storageId: await store(t, "audio/mp4") },
		poster: { sha256: SHA(sha), storageId: await store(t, "image/webp") },
		video: { sha256: SHA(sha), storageId: await store(t, "video/mp4") },
	};
}

const upsert = (
	t: T,
	args: Parameters<
		typeof t.mutation<typeof internal.quoteBackgrounds.catalogue.upsert>
	>[1]
) => t.mutation(internal.quoteBackgrounds.catalogue.upsert, args);

const loop = (key: string, order: number, plus = true) => ({
	...still(key, order, plus),
	kind: "loop" as const,
});

describe("list", () => {
	it("returns the active backgrounds in order, loops with their URLs", async () => {
		const user = await asNewUser();
		const t = user.root;
		await upsert(t, { ...loop("quiet-lake", 3), ...(await loopFiles(t)) });
		await upsert(t, { ...still("poster", 0), ink: "dark" });
		await upsert(t, still("night", 2));
		await upsert(t, still("dunes", 1, true));
		await upsert(t, { ...still("retired", 4), active: false });

		const list = await user.t.query(api.quoteBackgrounds.catalogue.list, {});
		expect(list.map((b) => b.key)).toEqual([
			"poster",
			"dunes",
			"night",
			"quiet-lake",
		]);
		expect(list[0]).toEqual({
			ink: "dark",
			key: "poster",
			kind: "still",
			name: "poster",
			plus: false,
		});
		expect(list[1].plus).toBe(true);
		expect(list[3]).toMatchObject({
			audioUrl: expect.any(String),
			kind: "loop",
			plus: true,
			posterUrl: expect.any(String),
			videoUrl: expect.any(String),
		});
	});

	it("leaves out a loop with no video or poster, and serves one without sound", async () => {
		const user = await asNewUser();
		const t = user.root;
		const files = await loopFiles(t);
		await upsert(t, loop("no-media", 0));
		await upsert(t, { ...loop("no-poster", 1), video: files.video });
		await upsert(t, {
			...loop("silent", 2),
			poster: files.poster,
			video: files.video,
		});
		const gone = await loopFiles(t, "b");
		await upsert(t, { ...loop("deleted-blob", 3), ...gone });
		await t.run((ctx) => ctx.storage.delete(gone.video.storageId));

		const list = await user.t.query(api.quoteBackgrounds.catalogue.list, {});
		expect(list.map((b) => b.key)).toEqual(["silent"]);
		expect(list[0]).not.toHaveProperty("audioUrl");
	});

	it("refuses signed out", async () => {
		await expectCode(
			() => asUnauthed().query(api.quoteBackgrounds.catalogue.list, {}),
			"not_authenticated"
		);
	});
});
