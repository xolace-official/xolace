import { ConvexError } from "convex/values";
import {
	type AudioMetadata,
	useAudioPlayer,
	useAudioPlayerStatus,
} from "expo-audio";
import { useEffect, useRef, useState } from "react";
import { afterDryTap, ranDry, seekWithin } from "@/lib/audio/offline-playback";
import { nativeLoop, nativeVolume } from "@/lib/audio/playback-level";
import {
	audioFocusEpoch,
	claimAudioFocus,
	claimAudioSession,
	holdsAudioFocus,
} from "@/lib/audio/session";
import { useOffline } from "@/lib/connection/use-connection";

export interface Playable {
	durationSec: number;
	expiresAt: number;
	url: string;
}

const EXPIRY_MARGIN_MS = 5 * 60 * 1000;
const MINT_RETRIES = 3;
const MINT_BACKOFF_MS = 500;
const LAP_WINDOW_SEC = 2;

export interface PlaybackReturn<T> {
	currentTime: number;
	didJustFinish: boolean;
	duration: number;
	error: Error | null;
	isLoaded: boolean;
	isPlaying: boolean;
	/** Natural plays to the end while looping. A looping player never reports `didJustFinish`,
	 * so this is the finish signal then. */
	laps: number;
	loop: boolean;
	/**
	 * The track ran out of what it had loaded while the device is offline and
	 * paused ("Paused · you're offline", #1009). Once back, a tap gets a
	 * fresh link and resumes from the same spot; nothing resumes on its own.
	 */
	pausedOffline: boolean;
	seekTo: (seconds: number) => Promise<void>;
	setLoop: (loop: boolean) => void;
	setVolume: (volume: number) => void;
	toggle: () => void;
	track: T | null | undefined;
	volume: number;
}

export interface PlaybackOptions {
	gain?: number;
	stopAtEnd?: boolean;
}

export function usePlayback<T extends Playable>(
	key: string,
	fetchTrack: () => Promise<T | null>,
	lockScreen: (track: T) => AudioMetadata,
	{ gain = 1, stopAtEnd = false }: PlaybackOptions = {}
): PlaybackReturn<T> {
	const [track, setTrack] = useState<T | null | undefined>(undefined);
	const [error, setError] = useState<Error | null>(null);
	const pending = useRef<{ seek: number; play: boolean; epoch: number } | null>(
		null
	);
	const [volume, setVolumeState] = useState(1);
	const [loop, setLoop] = useState(false);
	const [laps, setLaps] = useState(0);
	const lastTime = useRef(0);
	const focus = useRef(null);
	// Offline (#1009): it plays on from what's loaded, then pauses (`dry`)
	// until a tap once back. `wantsToPlay` is the listener's last ask, which
	// a stall doesn't change; `reached` is how far this player has played.
	const offline = useOffline();
	const [dry, setDry] = useState(false);
	const wantsToPlay = useRef(false);
	const reached = useRef(0);

	const mint = async (): Promise<T | null> => {
		for (let attempt = 0; ; attempt++) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: retries with backoff: each attempt waits for the last one to fail
				return await fetchTrack();
			} catch (e) {
				if (e instanceof ConvexError || attempt >= MINT_RETRIES) {
					throw e;
				}
				await new Promise((r) => setTimeout(r, MINT_BACKOFF_MS * 2 ** attempt));
			}
		}
	};

	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` names exactly what mint fetches; a new fetchTrack identity each render isn't a new track.
	// biome-ignore lint/plugin/no-unreasoned-effect: fetches the track's signed URL from the server for each new track.
	useEffect(() => {
		let cancelled = false;
		mint()
			.then((t) => {
				if (cancelled) {
					return;
				}
				setTrack(t);
				setError(null);
			})
			.catch((e) => {
				console.error("[usePlayback] mint failed:", e);
				if (!cancelled) {
					setError(e instanceof Error ? e : new Error(String(e)));
				}
			});
		return () => {
			cancelled = true;
		};
	}, [key]);

	const player = useAudioPlayer(track?.url ?? null);
	// A re-mint rebuilds the player, but `useAudioPlayerStatus` keeps the old
	// player's last status until the new one emits — read the live one until then.
	const eventStatus = useAudioPlayerStatus(player);
	const status =
		eventStatus.id === player.id ? eventStatus : player.currentStatus;

	// biome-ignore lint/correctness/useExhaustiveDependencies: track and lockScreen are read for lock-screen metadata only, not resume triggers.
	// biome-ignore lint/plugin/no-unreasoned-effect: resumes a new native player once it loads: seek, audio session, lock-screen controls.
	useEffect(() => {
		if (!(pending.current && status.isLoaded)) {
			return;
		}
		const { seek, play, epoch } = pending.current;
		pending.current = null;
		(async () => {
			if (seek > 0) {
				lastTime.current = seek;
				await player.seekTo(seek);
			}
			if (!play || (audioFocusEpoch() !== epoch && !holdsAudioFocus(focus))) {
				return;
			}
			await claimAudioSession(focus, () => player.pause());
			if (!holdsAudioFocus(focus)) {
				return;
			}
			if (track) {
				player.setActiveForLockScreen(true, lockScreen(track));
			}
			player.play();
		})().catch((e) => console.error("[usePlayback] resume failed:", e));
	}, [status.isLoaded, player]);

	// biome-ignore lint/plugin/no-unreasoned-effect: sets the native player's volume.
	useEffect(() => {
		player.volume = nativeVolume(volume, gain);
	}, [player, volume, gain]);

	// biome-ignore lint/plugin/no-unreasoned-effect: sets the native player's looping.
	useEffect(() => {
		player.loop = nativeLoop(loop, stopAtEnd);
	}, [player, loop, stopAtEnd]);

	// A new player (another track, or a fresh link) starts with nothing run
	// dry: an old track's offline pause mustn't carry over to it (#1009).
	// biome-ignore lint/correctness/useExhaustiveDependencies: player is the trigger: each new player starts from nothing played.
	// biome-ignore lint/plugin/no-unreasoned-effect: resets run-dry tracking for each new native player.
	useEffect(() => {
		lastTime.current = 0;
		reached.current = 0;
		setDry(false);
	}, [player]);

	// biome-ignore lint/plugin/no-unreasoned-effect: pauses the native player when it runs dry offline.
	useEffect(() => {
		if (!status.isBuffering) {
			wantsToPlay.current = status.playing;
		}
		if (
			ranDry({
				buffering: status.isBuffering,
				offline,
				wantsToPlay: wantsToPlay.current,
			})
		) {
			wantsToPlay.current = false;
			setDry(true);
			player.pause();
		}
	}, [status.playing, status.isBuffering, offline, player]);

	// Native looping wraps to 0 without a finish event; spot the wrap instead.
	// biome-ignore lint/correctness/useExhaustiveDependencies: a wrap shows up only as a time change; loop and the status flags are read as they are then.
	// biome-ignore lint/plugin/no-unreasoned-effect: counts a lap when the native player's time wraps while looping.
	useEffect(() => {
		const prev = lastTime.current;
		lastTime.current = status.currentTime;
		reached.current = Math.max(reached.current, status.currentTime);
		if (
			loop &&
			status.playing &&
			status.duration > 0 &&
			status.currentTime < prev &&
			status.duration - prev + status.currentTime < LAP_WINDOW_SEC
		) {
			setLaps((n) => n + 1);
		}
	}, [status.currentTime]);

	// A lock-screen play command resumes the native player without passing
	// through `toggle`, so claim focus from the status too.
	// biome-ignore lint/plugin/no-unreasoned-effect: claims audio focus when the native player starts from the lock screen.
	useEffect(() => {
		if (status.playing) {
			claimAudioFocus(focus, () => player.pause());
		}
	}, [status.playing, player]);

	// biome-ignore lint/plugin/no-unreasoned-effect: drops the lock-screen controls when the native player finishes.
	useEffect(() => {
		if (status.didJustFinish) {
			player.setActiveForLockScreen(false);
		}
	}, [status.didJustFinish, player]);

	// No lock-screen cleanup on unmount/re-mint: `useAudioPlayer` releases the
	// native player first, and its `sharedObjectWillRelease` already clears the
	// active lock-screen player. Calling into the released object throws.

	// A new link and a new player, which seeks (and plays) once it loads.
	const remint = async (seek: number, play: boolean) => {
		pending.current = { epoch: audioFocusEpoch(), play, seek };
		try {
			setTrack(await mint());
		} catch (e) {
			pending.current = null;
			console.error("[usePlayback] re-mint failed:", e);
			setError(e instanceof Error ? e : new Error(String(e)));
		}
	};

	const remintIfExpired = async (seek: number, play: boolean) => {
		if (!track || Date.now() + EXPIRY_MARGIN_MS < track.expiresAt) {
			return false;
		}
		await remint(seek, play);
		return true;
	};

	const toggle = async () => {
		if (!track) {
			return;
		}
		try {
			if (status.playing) {
				wantsToPlay.current = false;
				player.pause();
				return;
			}
			const tap = afterDryTap({ dry, offline });
			if (tap === "wait") {
				return;
			}
			if (tap === "fresh") {
				// The stalled player may never recover its stream: start over.
				setDry(false);
				await remint(status.currentTime, true);
				return;
			}
			const from = status.didJustFinish ? 0 : status.currentTime;
			if (await remintIfExpired(from, true)) {
				return;
			}
			if (!status.isLoaded) {
				pending.current = { epoch: audioFocusEpoch(), play: true, seek: 0 };
				return;
			}
			await claimAudioSession(focus, () => player.pause());
			if (status.didJustFinish) {
				lastTime.current = 0;
				await player.seekTo(0);
			}
			if (!holdsAudioFocus(focus)) {
				return;
			}
			player.setActiveForLockScreen(true, lockScreen(track));
			player.play();
		} catch (e) {
			console.error("[usePlayback] toggle failed:", e);
		}
	};

	const seekTo = async (seconds: number) => {
		if (!(track && status.isLoaded)) {
			return;
		}
		const clamped = Math.max(
			0,
			Math.min(seconds, status.duration || track.durationSec)
		);
		// Offline, never past what's loaded (#1009).
		if (
			seekWithin({ offline, reached: reached.current, to: clamped }) === null
		) {
			return;
		}
		try {
			// A range request on a dead URL 403s, so seeking re-mints too.
			if (await remintIfExpired(clamped, status.playing)) {
				return;
			}
			lastTime.current = clamped;
			await player.seekTo(clamped);
		} catch (e) {
			console.error("[usePlayback] seek failed:", e);
		}
	};

	return {
		currentTime: status.currentTime,
		didJustFinish: status.didJustFinish,
		duration: status.duration || track?.durationSec || 0,
		error,
		isLoaded: status.isLoaded,
		isPlaying: status.playing,
		laps,
		loop,
		pausedOffline: dry && offline,
		seekTo,
		setLoop,
		setVolume: (v) => setVolumeState(Math.max(0, Math.min(1, v))),
		toggle,
		track,
		volume,
	};
}
