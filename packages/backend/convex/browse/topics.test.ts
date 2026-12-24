// @vitest-environment edge-runtime
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import {
	asNewUser,
	asUnauthed,
	type SeededUser,
} from "../test/harness.helpers";
import { aggregatesMock } from "../test/mocks.helpers";

const NOT_AUTHENTICATED = /not_authenticated/;

vi.mock("../lib/aggregates", () => aggregatesMock());
vi.mock("../ai/paths/audioTracks", () => ({
	r2: { getUrl: async (key: string) => `https://r2.test/${key}` },
}));
afterEach(() => vi.restoreAllMocks());

type Track = Omit<Doc<"audio_tracks">, "_id" | "_creationTime">;

const track = (
	slug: string,
	family: Track["family"],
	topic: string,
	extra: Partial<Track> = {}
): Track => ({
	active: true,
	durationSec: 60,
	family,
	key: `${family}/${slug}.m4a`,
	sha256: slug,
	slug,
	sourceTags: [],
	tags: [],
	thumbhash: `hash-${slug}`,
	thumbKey: `thumb/${slug}.webp`,
	thumbSha256: slug,
	title: slug,
	topic,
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

async function seed(user: SeededUser, tracks: Track[]) {
	await user.root.run(async (ctx) => {
		for (const t of tracks) {
			await ctx.db.insert("audio_tracks", t);
		}
	});
}

describe("browse.topics.getTopicHeader", () => {
	it("requires a signed-in user, like the other browse reads", async () => {
		await expect(
			asUnauthed().query(api.browse.topics.getTopicHeader, { slug: "sleep" })
		).rejects.toThrow(NOT_AUTHENTICATED);
	});
});

describe("topicTitle on track items (B5)", () => {
	it("keeps every field old clients read, with only topicTitle added", async () => {
		const user = await asNewUser();
		await seed(user, [
			track("ep1", "support", "audio_topic_sadness", {
				episodeNumber: 1,
				series: "the-spectrum",
				seriesTitle: "The Spectrum",
				thumbhash: "hash",
			}),
		]);

		const [item] = await user.t.query(api.browse.topics.getTopic, {
			slug: "sadness",
		});
		const { _id, ...rest } = item;
		expect(rest).toEqual({
			attribution: "Sage",
			durationSec: 60,
			episodeNumber: 1,
			family: "support",
			series: "the-spectrum",
			seriesTitle: "The Spectrum",
			slug: "ep1",
			thumbhash: "hash",
			thumbUrl: "https://r2.test/thumb/ep1.webp",
			title: "ep1",
			topicTitle: "Sadness",
		});
	});
});
