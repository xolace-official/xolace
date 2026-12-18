// @vitest-environment edge-runtime
/**
 * The admin Search index page's backend: each meaning namespace's source rows
 * against the keys indexed in it, and the backfill buttons, which only
 * schedule. The rag and migrations components aren't registered in the test
 * backend, so both are faked at their client seams: a namespace is a list of
 * ready keys, a migration a status row.
 */
import type { MigrationStatus } from "@convex-dev/migrations";
import type { EntryId } from "@convex-dev/rag";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { migrations } from "../migrations";
import { rag } from "../rag";
import {
	asAdmin,
	asNewUser,
	asUnauthed,
	asUser,
} from "../test/harness.helpers";

const NOT_AUTHENTICATED = /not_authenticated|Not authenticated/;
const FORBIDDEN = /forbidden|Admin role required/;

// `migrations.ts` imports the aggregate, so the mock loads before the helpers would.
vi.mock("../lib/aggregates", async () =>
	(await import("../test/mocks.helpers")).aggregatesMock()
);

/** namespace → its ready keys. */
let indexed: Map<string, string[]>;
/** Namespaces whose read hits the cap. */
let capped: Set<string>;
/** Keys `deleteByKeyAsync` was asked to drop, as `namespace/key`. */
let deleted: string[];
/** migration name → status; anything unset has never run. */
let migrationState: Map<string, Partial<MigrationStatus>>;

beforeEach(() => {
	vi.useFakeTimers();
	indexed = new Map();
	capped = new Set();
	deleted = [];
	migrationState = new Map();
	vi.spyOn(rag, "getNamespace").mockImplementation(
		async (_ctx, { namespace }) =>
			await Promise.resolve(
				indexed.has(namespace)
					? ({ namespaceId: namespace } as Awaited<
							ReturnType<typeof rag.getNamespace>
						>)
					: null
			)
	);
	vi.spyOn(rag, "list").mockImplementation(
		async (_ctx, args) =>
			await Promise.resolve({
				continueCursor: "",
				isDone: !capped.has(args.namespaceId ?? ""),
				page: (indexed.get(args.namespaceId ?? "") ?? []).map((key) => ({
					entryId: `entry-${key}` as EntryId,
					filterValues: [],
					importance: 1,
					key,
					status: "ready" as const,
				})),
			})
	);
	vi.spyOn(rag, "deleteByKeyAsync").mockImplementation(
		async (_ctx, { key, namespaceId }) => {
			deleted.push(`${namespaceId}/${key}`);
			await Promise.resolve();
		}
	);
	vi.spyOn(rag, "add").mockResolvedValue(
		{} as Awaited<ReturnType<typeof rag.add>>
	);
	// Reversed, like the component's own `getStatus`.
	vi.spyOn(migrations, "getStatus").mockImplementation(
		async (_ctx, { migrations: names = [] }) =>
			await Promise.resolve(
				[...names].reverse().map((ref) => {
					const name = typeof ref === "string" ? ref : getFunctionName(ref);
					return {
						isDone: false,
						latestStart: 0,
						name,
						processed: 0,
						state: "unknown" as const,
						...migrationState.get(name),
					};
				})
			)
	);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const TRACK = {
	durationSec: 300,
	family: "support" as const,
	key: "support/x.m4a",
	sha256: "audio-sha",
	sourceTags: [],
	tags: ["calm"],
	thumbKey: "thumb/x.webp",
	thumbSha256: "thumb-sha",
	title: "Track",
};

const ENTRY = {
	dek: "D",
	kind: "advice" as const,
	lastReviewedAt: 1,
	primarySubject: "grief",
	readMin: 4,
	reuse: "adapted" as const,
};

async function seed() {
	const root = asUnauthed();
	const t = asAdmin(1, root);
	const ids = await t.run(async (ctx) => {
		const track = (slug: string, topic: string, extra = {}) =>
			ctx.db.insert("audio_tracks", {
				...TRACK,
				active: true,
				slug,
				title: slug.toUpperCase(),
				topic,
				...extra,
			});
		await track("calm-one", "audio_topic_grief");
		await track("calm-two", "audio_topic_grief", {
			series: "reality-not-false-hope",
		});
		// Retired: belongs nowhere, but its topic's namespace still shows.
		await track("old", "audio_topic_anger", { active: false });

		const entry = (slug: string, active: boolean) =>
			ctx.db.insert("library_entries", { ...ENTRY, active, slug, title: slug });
		const live = await entry("on-loss", true);
		const unindexed = await entry("on-anger", true);
		const retired = await entry("on-fear", false);

		for (const [title, active] of [
			["box_breathing", true],
			["body_scan", true],
			["old_exercise", false],
		] as const) {
			await ctx.db.insert("exercises", {
				active,
				createdAt: 0,
				estimatedMinutes: 2,
				intensityRange: { max: 10, min: 0 },
				steps: [],
				targetEmotions: [],
				title,
				type: "grounding",
				updatedAt: 0,
			});
		}
		return { live, retired, unindexed };
	});

	const xolacer = async (
		n: number,
		fields: Partial<Doc<"xolacer_profiles">> = {}
	): Promise<Id<"emotional_profiles">> => {
		const { profileId } = await asNewUser(n, root);
		await t.run((ctx) =>
			ctx.db.insert("xolacer_profiles", {
				active: true,
				bio: "I've sat where you are.",
				complete: true,
				createdAt: 0,
				displayName: `Xolacer ${n}`,
				emotionalProfileId: profileId,
				updatedAt: 0,
				...fields,
			})
		);
		return profileId;
	};
	const listening = await xolacer(2);
	const paused = await xolacer(3, { active: false });
	const noBio = await xolacer(4, { bio: undefined });
	return { ...ids, listening, noBio, paused, t };
}

const byIndex = (rows: Awaited<ReturnType<typeof statusOf>>, index: string) => {
	const row = rows.find((r) => r.index === index);
	if (!row) {
		throw new Error(`no ${index} row`);
	}
	return row;
};

const statusOf = (t: ReturnType<typeof asAdmin>) =>
	t.query(api.admin.searchIndex.status, {});

describe("admin/searchIndex gate", () => {
	it("rejects anyone without the admin role", async () => {
		await expect(
			asUnauthed().query(api.admin.searchIndex.status, {})
		).rejects.toThrow(NOT_AUTHENTICATED);
		await expect(
			asUser().mutation(api.admin.searchIndex.start, { index: "exercises" })
		).rejects.toThrow(FORBIDDEN);
	});
});

describe("admin/searchIndex start", () => {
	const scheduled = (t: ReturnType<typeof asAdmin>) =>
		t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect());

	it("won't start a series that's already running", async () => {
		const t = asAdmin();
		migrationState.set("migrations:backfillTrackIndex", {
			state: "inProgress",
		});
		await expect(
			t.mutation(api.admin.searchIndex.start, { index: "tracks" })
		).rejects.toThrow("already backfilling");
		expect(await scheduled(t)).toEqual([]);
	});
});

describe("admin/searchIndex stale keys", () => {
	it("flags a capped read and won't remove from it", async () => {
		const { t, retired } = await seed();
		indexed.set("library", [retired]);
		capped.add("library");

		expect(byIndex(await statusOf(t), "library").namespaces[0]?.truncated).toBe(
			true
		);
		await expect(
			t.mutation(api.admin.searchIndex.removeStale, { index: "library" })
		).rejects.toThrow("too large");
		expect(deleted).toEqual([]);
	});
});
