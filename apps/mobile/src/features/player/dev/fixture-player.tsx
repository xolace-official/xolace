import { router } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
	pickSleep,
	SLEEP_OFF,
	type SleepTimer,
	tickSleep,
} from "@/lib/now-playing/sleep-timer";
import { type ListenedPiece, pieceTrack } from "../piece/piece-model";
import { PieceScreen } from "../piece/piece-screen";
import { type Player, PlayerProvider } from "../player-data";
import {
	type BoundTrackFields,
	type PlayerStatus,
	type Seek,
	settledPosition,
	skipTarget,
	sleepFading,
	sleepPill,
	sleepVoice,
	toPlayerTrack,
} from "../player-model";
import { PlayerScreen } from "../player-screen";

const TICK_MS = 1000;
const SLOW_TICK_MS = 250;
const MS_PER_S = 1000;
const VOLUME = 0.78;

export interface FixtureProps {
	at?: number;
	paused?: boolean;
	/** Ran out of what it had loaded offline (#1009). */
	pausedOffline?: boolean;
	/** One of the maker's pieces, in its own player (#1006), in place of `track`. */
	piece?: ListenedPiece;
	repeat?: boolean;
	seekLatencyMs?: number;
	sleep?: SleepTimer;
	status?: PlayerStatus;
	still?: boolean;
	track?: BoundTrackFields;
	unguarded?: boolean;
}

const fixtureTrack = (track?: BoundTrackFields, piece?: ListenedPiece) => {
	if (piece) {
		return pieceTrack(piece);
	}
	return track ? toPlayerTrack(track) : null;
};

function FixturePlayer({
	track,
	piece,
	status = "ready",
	at = 0,
	paused = false,
	repeat: repeatAt = false,
	sleep: sleepAt = SLEEP_OFF,
	pausedOffline = false,
	still = false,
	seekLatencyMs = 0,
	unguarded = false,
}: FixtureProps) {
	const [position, setPosition] = useState(at);
	const [playing, setPlaying] = useState(!paused && status === "ready");
	const [repeat, setRepeat] = useState(repeatAt);
	const [volume, setVolume] = useState(VOLUME);
	const [sleep, setSleep] = useState(sleepAt);
	const duration = piece?.durationSec ?? track?.durationSec ?? 0;
	const lastSeek = useRef<Seek | null>(null);
	const landing = useRef<ReturnType<typeof setTimeout> | null>(null);
	const tickMs = seekLatencyMs > 0 ? SLOW_TICK_MS : TICK_MS;
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the landing timer on unmount.
	useEffect(
		() => () => {
			if (landing.current) {
				clearTimeout(landing.current);
			}
		},
		[]
	);

	// biome-ignore lint/plugin/no-unreasoned-effect: a dev-state interval that plays the fixture's clock and sleep timer.
	useEffect(() => {
		if (!playing || still) {
			return;
		}
		const step = tickMs / MS_PER_S;
		const id = setInterval(() => {
			setPosition((p) => {
				if (p + step >= duration) {
					return repeat ? 0 : duration;
				}
				return p + step;
			});
			setSleep((t) => {
				const { next, pause } = tickSleep(t, step);
				if (pause) {
					setPlaying(false);
				}
				return next;
			});
		}, tickMs);
		return () => clearInterval(id);
	}, [playing, still, duration, repeat, tickMs]);

	const seek = (s: number) => {
		const to = Math.max(0, Math.min(duration, Math.round(s)));
		lastSeek.current = { at: Date.now(), to };
		setSleep((t) => ({ ...t, slept: false }));
		if (seekLatencyMs <= 0) {
			setPosition(to);
			return;
		}
		if (landing.current) {
			clearTimeout(landing.current);
		}
		landing.current = setTimeout(() => setPosition(to), seekLatencyMs);
	};
	const value: Player = {
		actions: {
			close: () => router.back(),
			openCrisisHelp: () => router.push("/crisis-resources"),
			retry: () => undefined,
			seek,
			setRepeat,
			setSleep: (c) => setSleep(pickSleep(c)),
			settled: (heardAt) =>
				unguarded
					? heardAt
					: settledPosition(heardAt, lastSeek.current, Date.now()),
			setVolume,
			skip: (by) => {
				setPosition((current) => skipTarget(current, by, duration));
			},
			toggle: () => {
				setPlaying((p) => !p);
				setSleep((t) => ({ ...t, slept: false }));
			},
		},
		state: {
			pausedOffline: pausedOffline && !playing,
			playing,
			repeat,
			sleep: {
				choice: sleep.choice,
				fading: sleepFading(sleep),
				pill: sleepPill(sleep),
				voice: sleepVoice(sleep),
			},
			slept: sleep.slept,
			status,
			track: status === "ready" ? fixtureTrack(track, piece) : null,
			volume,
		},
	};
	return (
		<PlayerProvider clock={{ duration, position }} value={value}>
			{piece ? <PieceScreen /> : <PlayerScreen />}
		</PlayerProvider>
	);
}

export const fixture = (props: FixtureProps) => ({
	options: { headerShown: false },
	Screen: () => <FixturePlayer {...props} />,
});
