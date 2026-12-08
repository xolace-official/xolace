import { describe, expect, it } from "vitest";
import { topicTracks } from "@/features/explore/dev/fixtures";
import {
	hasBothKinds,
	initialFilter,
	topicSections,
} from "@/features/explore/explore-model";

const sleep = topicTracks("sleep");

describe("initialFilter and hasBothKinds", () => {
	it("preselects a known chip only when there are chips", () => {
		expect(initialFilter("music", true)).toBe("music");
		expect(initialFilter("support", true)).toBe("support");
		expect(initialFilter("music", false)).toBe("all");
		expect(initialFilter("podcasts", true)).toBe("all");
		expect(initialFilter(undefined, true)).toBe("all");
	});
	it("shows chips only for a topic with both kinds", () => {
		expect(hasBothKinds({ musicCount: 1, supportCount: 1 })).toBe(true);
		expect(hasBothKinds({ musicCount: 8, supportCount: 0 })).toBe(false);
	});
});

describe("topicSections", () => {
	it("All: the series, then the singles, then music", () => {
		const s = topicSections(sleep, "all");
		expect(s.map((x) => x.tracks.length)).toEqual([5, 7, 8]);
	});
	it("Support audio leaves music out, Music leaves the spoken out", () => {
		expect(topicSections(sleep, "support").map((x) => x.key)).toEqual([
			"series:wind-down",
			"support",
		]);
		expect(topicSections(sleep, "music").map((x) => x.key)).toEqual(["music"]);
	});
	it("runs episodes by number, whatever order they arrive in", () => {
		const [series] = topicSections([...sleep].reverse(), "all");
		expect(series.tracks.map((t) => t.episodeNumber)).toEqual([1, 2, 3, 4, 5]);
	});
});
