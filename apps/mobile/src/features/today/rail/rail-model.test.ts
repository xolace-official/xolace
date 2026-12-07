import type { Id } from "@xolace/backend/dataModel";
import { describe, expect, it } from "vitest";
import { quietTile, railTiles } from "./rail-model";

type Shelf = Parameters<typeof railTiles>[0];

const item = (slug: string, family: "music" | "support"): Shelf[number] => ({
	_id: slug as Id<"audio_tracks">,
	attribution: undefined,
	family,
	slug,
	thumbhash: undefined,
	thumbUrl: `https://cdn/${slug}.jpg`,
	title: slug,
});

describe("quietTile", () => {
	it("is the rail's first music", () => {
		const tiles = railTiles([
			item("voice", "support"),
			item("quiet", "music"),
			item("rain", "music"),
		]);
		expect(quietTile(tiles)?.slug).toBe("quiet");
	});

	it("falls back to the first track when the rail has no music", () => {
		expect(quietTile(railTiles([item("voice", "support")]))?.slug).toBe(
			"voice"
		);
	});
});
