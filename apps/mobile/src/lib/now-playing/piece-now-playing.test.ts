import type { Id } from "@xolace/backend/dataModel";
import { beforeEach, describe, expect, it } from "vitest";
import {
	clearNowPlaying,
	nowPlaying,
	playPiece,
	setNowPlaying,
} from "@/lib/now-playing/now-playing-store";
import {
	clearNowPlayingPiece,
	nowPlayingPiece,
} from "@/lib/now-playing/piece-now-playing";
import {
	pickSleep,
	setSleepTimer,
	sleepTimer,
} from "@/lib/now-playing/sleep-timer";

const MORNING = "k17morning" as Id<"pieces">;
const EVENING = "k17evening" as Id<"pieces">;
const TWIG = "k57twig" as Id<"path_steps">;

describe("a piece as what's playing (#1006)", () => {
	beforeEach(() => {
		clearNowPlaying();
		clearNowPlayingPiece();
	});

	it("takes over from a library track, and a track takes over from it: one plays", () => {
		setNowPlaying({ from: "library-hub", slug: "rain" });
		playPiece({ pieceId: MORNING });
		expect(nowPlaying()).toBeNull();
		expect(nowPlayingPiece()).toEqual({ pieceId: MORNING });

		setNowPlaying({ from: "library-hub", slug: "rain" });
		expect(nowPlayingPiece()).toBeNull();
		expect(nowPlaying()?.slug).toBe("rain");
	});

	it("keeps the twig it was opened from when the same piece is opened again without one", () => {
		playPiece({ pieceId: MORNING, stepId: TWIG });
		playPiece({ pieceId: MORNING });
		expect(nowPlayingPiece()).toEqual({ pieceId: MORNING, stepId: TWIG });

		playPiece({ pieceId: EVENING });
		expect(nowPlayingPiece()).toEqual({ pieceId: EVENING });
	});

	it("plays from the kit it was opened from, and as their own when opened without one", () => {
		const kitItem = {
			installId: "k97copy" as Id<"kit_installs">,
			itemKey: "i1",
		};
		playPiece({ kitItem, pieceId: MORNING });
		expect(nowPlayingPiece()).toEqual({ kitItem, pieceId: MORNING });
		playPiece({ pieceId: MORNING });
		expect(nowPlayingPiece()).toEqual({ pieceId: MORNING });
	});

	it("carries a running sleep timer over, as a new track does", () => {
		setNowPlaying({ from: "library-hub", slug: "rain" });
		setSleepTimer(pickSleep(30));
		playPiece({ pieceId: MORNING });
		expect(sleepTimer().choice).toBe(30);
	});
});
