import { useEffect, useRef, useState } from "react";
import { ActivityIndicator } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useListenMarks } from "@/lib/audio/use-listen-marks";
import { usePlayback } from "@/lib/audio/use-playback";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { type Piece, usePiecesScreen } from "../pieces-data";
import { clock } from "../pieces-model";
import { Waveform } from "./waveform";

const WAVE_HEIGHT = 22;
const GLYPH = 16;
const DIMMED = 0.4;
const MS_PER_S = 1000;
const PLAY: { android: "play_arrow"; ios: "play.fill" } = {
	android: "play_arrow",
	ios: "play.fill",
};
const PAUSE: { android: "pause"; ios: "pause.fill" } = {
	android: "pause",
	ios: "pause.fill",
};

const lengthSec = (piece: Piece) =>
	(piece.durationMs ?? piece.lengthS * MS_PER_S) / MS_PER_S;

interface Offline {
	/** The device is offline (#1009): play is dimmed until it's back. */
	offline: boolean;
	/** A dimmed play was tapped (true), or play went ahead (false). */
	onOffline: (told: boolean) => void;
}

/**
 * A ready piece's play row. Nothing is fetched until the first tap: then the
 * live player mints the maker-only link and plays along the waveform. If the
 * link can't be had, a tap mounts a fresh live player, which asks again.
 * Offline, play is dimmed and a tap only says why (#1009).
 */
export function PiecePlayer({
	piece,
	offline,
	onOffline,
}: { piece: Piece } & Offline) {
	// 0 until the first tap; each retry is a new key, so a new player and link.
	const [attempt, setAttempt] = useState(0);
	const start = () => {
		playSoftPress();
		onOffline(false);
		setAttempt((a) => a + 1);
	};
	if (attempt > 0) {
		return (
			<LivePlayer
				key={attempt}
				offline={offline}
				onOffline={onOffline}
				onRetry={start}
				piece={piece}
			/>
		);
	}
	return (
		<>
			<PlayButton
				dimmed={offline}
				onPress={offline ? () => onOffline(true) : start}
				playing={false}
			/>
			<Waveform height={WAVE_HEIGHT} peaks={piece.peaks} progress={0} />
			<AppText color="subtle" variant="caption">
				{clock(lengthSec(piece))}
			</AppText>
		</>
	);
}

function LivePlayer({
	piece,
	onRetry,
	offline,
	onOffline,
}: { piece: Piece; onRetry: () => void } & Offline) {
	const { actions } = usePiecesScreen();
	const p = usePlayback(
		piece._id,
		() => actions.playable(piece._id),
		() => ({ artist: C.lockScreenArtist, title: piece.title ?? C.title })
	);
	// New when this player mounted: the first tap marks it played (#1005).
	const [firstPlay] = useState(piece.isNew === true);
	useListenMarks(p, {
		finished: (first) =>
			actions.listened("finished", piece, firstPlay && first),
		played: (first) => actions.listened("played", piece, firstPlay && first),
	});
	const started = useRef(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: starts the native player once the piece's track has loaded.
	useEffect(() => {
		if (p.track && !started.current) {
			started.current = true;
			p.toggle();
		}
	}, [p.track, p.toggle]);
	const duration = p.duration || lengthSec(piece);
	// No link (an error, or none for this piece): nothing here can play it.
	const failed = p.error !== null || p.track === null;
	if (failed) {
		return (
			<>
				<PlayButton label={C.playRetry} onPress={onRetry} playing={false} />
				<Waveform height={WAVE_HEIGHT} peaks={piece.peaks} progress={0} />
				<AppText color="subtle" variant="caption">
					{C.playFailed}
				</AppText>
			</>
		);
	}
	// A player that ran dry offline can't load more until it's back (#1009).
	const loading = (p.track === undefined || !p.isLoaded) && !p.pausedOffline;
	// Offline, a paused piece waits; one playing on from its buffer can pause.
	const dimmed = offline && !p.isPlaying;
	let time = clock(p.isPlaying || p.currentTime > 0 ? p.currentTime : duration);
	if (p.pausedOffline) {
		time = C.offline.paused;
	}
	return (
		<>
			{loading ? (
				<ActivityIndicator size="small" />
			) : (
				<PlayButton
					dimmed={dimmed}
					onPress={() => {
						if (dimmed) {
							onOffline(true);
							return;
						}
						playSoftPress();
						onOffline(false);
						p.toggle();
					}}
					playing={p.isPlaying}
				/>
			)}
			<Waveform
				height={WAVE_HEIGHT}
				onSeek={(f) => p.seekTo(f * duration)}
				peaks={piece.peaks}
				progress={duration > 0 ? p.currentTime / duration : 0}
			/>
			<AppText
				color="subtle"
				numberOfLines={1}
				testID={p.pausedOffline ? "piece-paused-offline" : undefined}
				variant="caption"
			>
				{time}
			</AppText>
		</>
	);
}

function PlayButton({
	playing,
	onPress,
	label,
	dimmed = false,
}: {
	playing: boolean;
	onPress: () => void;
	label?: string;
	/** Offline (#1009): it can't play, and a tap says why. */
	dimmed?: boolean;
}) {
	const ink = useTokenColor("foreground");
	return (
		<PressScale
			accessibilityHint={dimmed ? C.offline.play : undefined}
			accessibilityLabel={label ?? (playing ? C.pause : C.play)}
			accessibilityRole="button"
			hitSlop={10}
			onPress={onPress}
			style={dimmed ? { opacity: DIMMED } : undefined}
			testID={playing ? "piece-pause" : "piece-play"}
		>
			<Icon color={ink} name={playing ? PAUSE : PLAY} size={GLYPH} />
		</PressScale>
	);
}
