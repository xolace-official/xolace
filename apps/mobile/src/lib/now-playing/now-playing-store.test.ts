import type { Id } from "@xolace/backend/dataModel";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
	type BoundTrack,
	clearNowPlaying,
	consumePlayOnLoad,
	endPreview,
	nowPlaying,
	playPiece,
	publishPlayback,
	setNowPlaying,
	startPreview,
} from "@/lib/now-playing/now-playing-store";
import {
	clearNowPlayingPiece,
	nowPlayingPiece,
	type PiecePlayback,
	publishPiecePlayback,
	takePieceResume,
} from "@/lib/now-playing/piece-now-playing";
import {
	pickSleep,
	setSleepTimer,
	sleepTimer,
} from "@/lib/now-playing/sleep-timer";

const AWAKE = "not-the-only-one-awake";
const RAIN = "rain-on-a-tin-roof";
const FROM = "library-hub";

describe("play on load, in the now-playing store", () => {
	beforeEach(() => {
		clearNowPlaying();
	});

	it("arms the flag even when the track is already the current one (the early return)", () => {
		setNowPlaying({ from: FROM, slug: AWAKE });
		setNowPlaying({ from: FROM, slug: AWAKE }, { play: true });
		expect(consumePlayOnLoad(AWAKE).asked).toBe(true);
	});

	it("is consumed once by the host: a later remount doesn't play again", () => {
		setNowPlaying({ from: FROM, slug: AWAKE }, { play: true });
		expect(consumePlayOnLoad(AWAKE).asked).toBe(true);
		expect(consumePlayOnLoad(AWAKE).asked).toBe(false);
	});

	it("carries where to start (Continue), once", () => {
		setNowPlaying(
			{ from: "explore-continue", slug: AWAKE },
			{ at: 312, play: true }
		);
		setNowPlaying({ from: "explore-continue", slug: AWAKE });
		expect(consumePlayOnLoad(AWAKE)).toEqual({ asked: true, at: 312 });
		setNowPlaying({ from: FROM, slug: RAIN }, { play: true });
		expect(consumePlayOnLoad(RAIN)).toEqual({ asked: true, at: 0 });
	});
});

describe("the sleep timer, with the now-playing track", () => {
	beforeEach(() => {
		clearNowPlaying();
	});

	it("ends with the track, but not while a piece plays (plan lapsed)", () => {
		setNowPlaying({ from: FROM, slug: AWAKE });
		setSleepTimer(pickSleep(15));
		clearNowPlaying();
		expect(sleepTimer().choice).toBe("off");

		playPiece({ pieceId: "k17morning" as Id<"pieces"> });
		setSleepTimer(pickSleep(15));
		clearNowPlaying();
		expect(sleepTimer()).toEqual(pickSleep(15));
		clearNowPlayingPiece();
	});

	it("carries a running timer to a new track, but not Paused by", () => {
		setNowPlaying({ from: FROM, slug: AWAKE });
		setSleepTimer({ ...pickSleep(30), slept: true });
		setNowPlaying({ from: FROM, slug: RAIN });
		expect(sleepTimer()).toEqual(pickSleep(30));
	});
});

function minted(currentTime: number, isPlaying: boolean) {
	const p = {
		currentTime,
		didJustFinish: false,
		duration: 600,
		error: null,
		isLoaded: true,
		isPlaying,
		laps: 0,
		loop: false,
		pausedOffline: false,
		seekTo: async () => undefined,
		setLoop: () => undefined,
		setVolume: () => undefined,
		toggle: vi.fn(),
		track: { family: "support" } as unknown as BoundTrack,
		volume: 1,
	};
	publishPlayback(p);
	return p;
}

const HELD = "low-tide";
const PLACE = 95;

describe("Hold to hear, through the now-playing track", () => {
	beforeEach(() => {
		clearNowPlaying();
	});

	it("pauses what plays, plays the held track from the top, then puts it back playing", () => {
		setNowPlaying({ from: FROM, slug: AWAKE });
		consumePlayOnLoad(AWAKE);
		const was = minted(PLACE, true);
		expect(startPreview(HELD)).toBe(true);
		expect(was.toggle).toHaveBeenCalledOnce();
		expect(nowPlaying()).toEqual({ preview: true, slug: HELD });
		expect(consumePlayOnLoad(HELD)).toEqual({ asked: true, at: 0 });
		endPreview();
		expect(nowPlaying()).toEqual({ from: FROM, slug: AWAKE });
		expect(consumePlayOnLoad(AWAKE)).toEqual({ asked: true, at: PLACE });
	});

	it("puts a paused track back where it was, still paused", () => {
		setNowPlaying({ from: FROM, slug: AWAKE });
		const was = minted(PLACE, false);
		startPreview(HELD);
		expect(was.toggle).not.toHaveBeenCalled();
		endPreview();
		expect(consumePlayOnLoad(AWAKE)).toEqual({ asked: false, at: PLACE });
	});

	it("leaves a track chosen since alone", () => {
		startPreview(HELD);
		setNowPlaying({ from: "topic", slug: RAIN }, { play: true });
		endPreview();
		expect(nowPlaying()).toEqual({ from: "topic", slug: RAIN });
	});

	it("puts a piece back where it was, its sleep timer still running", () => {
		const piece = { pieceId: "k17morning" as Id<"pieces"> };
		clearNowPlayingPiece();
		playPiece(piece);
		setSleepTimer(pickSleep(30));
		const was = minted(PLACE, true);
		publishPlayback(null);
		publishPiecePlayback(was as unknown as PiecePlayback);

		expect(startPreview(HELD)).toBe(true);
		expect(was.toggle).toHaveBeenCalledOnce();
		expect(nowPlayingPiece()).toBeNull();
		endPreview();

		expect(nowPlaying()).toBeNull();
		expect(nowPlayingPiece()).toEqual(piece);
		expect(takePieceResume(piece.pieceId)).toEqual({ at: PLACE, play: true });
		expect(takePieceResume(piece.pieceId)).toBeNull();
		expect(sleepTimer()).toEqual(pickSleep(30));
		clearNowPlayingPiece();
	});
});
