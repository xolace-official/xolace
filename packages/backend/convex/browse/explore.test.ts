// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { r2 } from "../ai/paths/audioTracks";
import { seedMetadata, seedSession } from "../test/fixtures.helpers";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";
import { forYouFor } from "./explore";

vi.mock("../lib/aggregates", () => aggregatesMock());

const BASE = Date.UTC(2026, 10, 19, 12);
const MIN = 60_000;

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(BASE);
	vi.spyOn(r2, "getUrl").mockImplementation(
		async (key) => `https://r2.test/${key}`
	);
	vi.spyOn(r2, "deleteObject").mockResolvedValue(undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

type Track = Omit<Doc<"audio_tracks">, "_id" | "_creationTime">;
type Entry = Omit<Doc<"library_entries">, "_id" | "_creationTime">;

const LICENCE = {
	acquiredAt: 0,
	artist: "Artist",
	attributionRequired: true,
	attributionText: "Music by Artist",
	licenceName: "Pixabay",
	licenceUrl: "https://pixabay.com/service/license-summary/",
	source: "Pixabay",
	sourceUrl: "https://pixabay.com",
};

const track = (
	slug: string,
	extra: Partial<Track> = {},
	family: Track["family"] = "support"
): Track => ({
	active: true,
	durationSec: 600,
	family,
	key: `${family}/${slug}.mp3`,
	sha256: slug,
	slug,
	sourceTags: [],
	tags: [],
	thumbKey: `thumb/${slug}.webp`,
	thumbSha256: slug,
	title: slug,
	topic: family === "music" ? "music_topic_sleep" : "audio_topic_sleep",
	...(family === "music" ? { licence: LICENCE } : { narrators: ["Sage"] }),
	...extra,
});

const entry = (slug: string, extra: Partial<Entry> = {}): Entry => ({
	active: true,
	dek: "D",
	kind: "explainer",
	lastReviewedAt: 1,
	primarySubject: "sleep",
	readMin: 8,
	reuse: "original",
	slug,
	title: slug,
	...extra,
});

const addTrack = (user: SeededUser, t: Track) =>
	user.root.run((ctx) => ctx.db.insert("audio_tracks", t));
const addEntry = (user: SeededUser, e: Entry) =>
	user.root.run((ctx) => ctx.db.insert("library_entries", e));

async function listenTo(
	user: SeededUser,
	trackId: Id<"audio_tracks">,
	positionSec: number,
	at: number
) {
	vi.setSystemTime(at);
	await user.t.mutation(api.audio.progress.record, { positionSec, trackId });
}

async function readTo(
	user: SeededUser,
	entryId: Id<"library_entries">,
	position: number,
	at: number
) {
	vi.setSystemTime(at);
	await user.t.mutation(api.library.reads.record, {
		entryId,
		opened: true,
		position,
	});
}

async function session(
	user: SeededUser,
	at: number,
	overrides: Partial<Doc<"emotional_metadata">> = {}
) {
	const sessionId = await seedSession(user.root, user.profileId, {
		createdAt: at,
	});
	await seedMetadata(user.root, sessionId, user.profileId, {
		createdAt: at,
		...overrides,
	});
}

const cont = (user: SeededUser) =>
	user.t.query(api.browse.explore.getContinue, {});
const forYou = (user: SeededUser) =>
	user.t.query(api.browse.explore.forYou, {});

describe("getContinue", () => {
	it("leaves out finished, barely started, retired and other people's items", async () => {
		const user = await asNewUser();
		const other = await asNewUser(2, user.root);
		const done = await addTrack(user, track("done"));
		const peek = await addTrack(user, track("peek"));
		const retired = await addTrack(user, track("retired"));
		const theirs = await addTrack(user, track("theirs"));
		const kept = await addTrack(user, track("kept"));
		const read = await addEntry(user, entry("finished-read"));
		const gone = await addEntry(user, entry("gone"));

		await listenTo(user, done, 120, BASE);
		await listenTo(user, done, 600, BASE + MIN);
		await listenTo(user, peek, 2, BASE);
		await listenTo(user, retired, 60, BASE);
		await listenTo(other, theirs, 60, BASE);
		await listenTo(user, kept, 60, BASE);
		await readTo(user, read, 0.5, BASE);
		await user.t.mutation(api.library.reads.record, {
			entryId: read,
			finished: true,
		});
		await readTo(user, gone, 0.5, BASE);
		await user.root.run(async (ctx) => {
			await ctx.db.patch("audio_tracks", retired, { active: false });
			await ctx.db.patch("library_entries", gone, { active: false });
		});

		expect((await cont(user)).map((c) => c.id)).toEqual([kept]);
	});
});

describe("forYou", () => {
	it("never names a sensitive life area or anything from a session at risk", async () => {
		const user = await asNewUser();
		await addTrack(user, track("t1", { tags: ["trauma", "work", "anxiety"] }));
		await session(user, BASE, {
			primaryEmotion: "fear",
			thematicTags: ["trauma"],
		});
		await session(user, BASE + MIN, {
			primaryEmotion: "anxiety",
			riskFlag: true,
			thematicTags: ["work"],
		});
		expect(await forYou(user)).toBeNull();

		await session(user, BASE + 2 * MIN, {
			primaryEmotion: "anxiety",
			safeguardLevel: "crisis",
			thematicTags: ["work"],
		});
		expect(await forYou(user)).toBeNull();
	});

	describe("Don't use my sessions here", () => {
		const tablesRead = (user: SeededUser) =>
			user.root.run(async (ctx) => {
				const read = new Set<string>();
				const db = new Proxy(ctx.db, {
					get(target, prop, receiver) {
						if (prop === "query") {
							return (table: string) => {
								read.add(table);
								return target.query(table as "users");
							};
						}
						if (prop === "get") {
							return (table: string, id?: string) => {
								read.add(id === undefined ? "<untyped get>" : table);
								return target.get(table as "users", id as Id<"users">);
							};
						}
						const value = Reflect.get(target, prop, receiver);
						return typeof value === "function" ? value.bind(target) : value;
					},
				});
				const result = await forYouFor(
					{ ...ctx, db } as unknown as QueryCtx,
					user.profileId
				);
				return { read: [...read].sort(), result };
			});

		async function namedWork() {
			const user = await asNewUser();
			await addTrack(user, track("leaving-work", { tags: ["work"] }));
			await session(user, BASE, { thematicTags: ["work"] });
			return user;
		}

		it("when off, answers null and reads nothing but the preferences row", async () => {
			const user = await namedWork();
			await user.t.mutation(api.preferences.explore.setUsesSessions, {
				usesSessions: false,
			});

			expect(await forYou(user)).toBeNull();
			const { read, result } = await tablesRead(user);
			expect(result).toBeNull();
			expect(read).toEqual(["preferences"]);
		});
	});
});
