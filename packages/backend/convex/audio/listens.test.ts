// @vitest-environment edge-runtime
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import { asNewUser, type SeededUser } from "../test/harness.helpers";
import { aggregatesMock, revenuecatMock } from "../test/mocks.helpers";

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../revenuecat", () => revenuecatMock(false));

const BASE = Date.UTC(2026, 0, 5, 12);

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(BASE);
});
afterEach(() => vi.useRealTimers());

const seedTrack = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db.insert("audio_tracks", {
			active: true,
			durationSec: 40,
			family: "music",
			key: "music/rain.m4a",
			sha256: "a",
			slug: "rain",
			sourceTags: [],
			tags: [],
			thumbKey: "thumb/b.webp",
			thumbSha256: "b",
			title: "Rain",
			topic: "music_topic_calm",
		})
	);
const logRows = (user: SeededUser) =>
	user.root.run((ctx) =>
		ctx.db
			.query("activity_log")
			.withIndex("by_emotionalProfileId_and_dayKey_and_actionType", (q) =>
				q.eq("emotionalProfileId", user.profileId)
			)
			.collect()
	);

describe("audio.listens.recordListen", () => {
	it("needs a signed-in user", async () => {
		const user = await asNewUser();
		const trackId = await seedTrack(user);

		await expect(
			user.root.mutation(api.audio.listens.recordListen, { trackId })
		).rejects.toThrow();
		expect(await logRows(user)).toEqual([]);
	});
});
