// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { internal } from "../_generated/api";
import { asUnauthed } from "../test/harness.helpers";
import { ragMock } from "../test/mocks.helpers";

const CONSENT_RECORDED_AT = /consentRecordedAt/;
const SAFETY_REVIEWED_AT = /safetyReviewedAt/;
const GHOST = /ghost/;

const index = vi.hoisted(() => ({
	added: [] as { namespace: string; key: string; text: string }[],
	deleted: [] as string[],
}));
vi.mock("../rag", () => ragMock({}, index.deleted, index.added));
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	index.added.length = 0;
	index.deleted.length = 0;
});

const source = {
	attributionText:
		"Contains public sector information licensed under the OGL v3.0",
	dropBrandingIfAdapted: true,
	licence: "OGL v3.0",
	name: "NHS",
	permission: "not_required" as const,
	refreshDays: 7,
	slug: "nhs",
};

type EntryArg = typeof internal.library.ingest.upsertEntry._args.entry;

const entry = (slug: string, extra: Partial<EntryArg> = {}): EntryArg => ({
	active: true,
	dek: `Dek ${slug}`,
	facets: { audience: ["student"], emotion: ["anxiety"] },
	kind: "advice",
	lastReviewedAt: 1,
	primarySubject: "anxiety",
	reuse: "adapted",
	slug,
	sources: [
		{
			pageTitle: "Stress",
			pageUrl: "https://www.nhs.uk/stress",
			source: "nhs",
		},
	],
	title: `Title ${slug}`,
	...extra,
});

async function withSource() {
	const t = asUnauthed();
	await t.mutation(internal.library.ingest.upsertSource, {
		sha256: "s1",
		source,
	});
	return t;
}

const ingest = (
	t: ReturnType<typeof asUnauthed>,
	e: EntryArg,
	markdown = "one two three",
	sha256 = "h1"
) =>
	t.mutation(internal.library.ingest.upsertEntry, {
		entry: e,
		markdown,
		sha256,
	});

async function row(t: ReturnType<typeof asUnauthed>, slug: string) {
	return await t.run(async (ctx) => {
		const e = await ctx.db
			.query("library_entries")
			.withIndex("by_slug", (q) => q.eq("slug", slug))
			.unique();
		if (!e) {
			return null;
		}
		const body = await ctx.db
			.query("library_entry_bodies")
			.withIndex("by_entryId", (q) => q.eq("entryId", e._id))
			.unique();
		const facets = await ctx.db
			.query("library_entry_facets")
			.withIndex("by_entryId", (q) => q.eq("entryId", e._id))
			.take(500);
		return { body, e, facets: facets.map((f) => `${f.axis}:${f.slug}`).sort() };
	});
}

describe("upsertEntry", () => {
	it("hard-fails a first-hand story with no consentRecordedAt", async () => {
		const t = await withSource();
		const story = entry("s", {
			active: false,
			kind: "story",
			reuse: "original",
			sources: [],
		});
		await expect(ingest(t, story)).rejects.toThrow(CONSENT_RECORDED_AT);
		expect(await row(t, "s")).toBeNull();
		expect(await ingest(t, { ...story, consentRecordedAt: 5 })).toEqual({
			action: "inserted",
		});
	});

	it("gates an active explainer on a safety review of the current body", async () => {
		const t = await withSource();
		const draft = entry("x", { active: false, kind: "explainer" });
		const live = { ...draft, active: true };

		await expect(ingest(t, live)).rejects.toThrow(SAFETY_REVIEWED_AT);
		expect(await ingest(t, draft)).toEqual({ action: "inserted" });
		await t.mutation(internal.library.admin.markSafetyReviewed, { slug: "x" });
		expect(await ingest(t, live, "one two three", "h2")).toEqual({
			action: "updated",
		});

		await expect(ingest(t, live, "edited", "h3")).rejects.toThrow(
			SAFETY_REVIEWED_AT
		);
		expect((await row(t, "x"))?.body?.markdown).toBe("one two three");

		await ingest(t, draft, "edited", "h4");
		expect((await row(t, "x"))?.e.safetyReviewedAt).toBeUndefined();
	});
});

describe("setActive", () => {
	it("flips an entry, and refuses to publish one that fails its gate", async () => {
		const t = await withSource();
		await ingest(t, entry("a"));
		await ingest(t, entry("x", { active: false, kind: "explainer" }));

		await t.mutation(internal.library.admin.setActive, {
			active: false,
			slug: "a",
		});
		expect((await row(t, "a"))?.e.active).toBe(false);
		await expect(
			t.mutation(internal.library.admin.setActive, { active: true, slug: "x" })
		).rejects.toThrow(SAFETY_REVIEWED_AT);
		await expect(
			t.mutation(internal.library.admin.setActive, {
				active: true,
				slug: "ghost",
			})
		).rejects.toThrow(GHOST);
	});
});
