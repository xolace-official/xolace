import { useEffect, useRef, useState } from "react";
import { ActivityIndicator } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { usePlayback } from "@/lib/audio/use-playback";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { PIECES_COPY as C } from "../copy";
import { type Piece, usePiecesScreen } from "../pieces-data";
import { clock } from "../pieces-model";
import { Waveform } from "./waveform";

const WAVE_HEIGHT = 22;
const GLYPH = 16;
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

/**
 * A ready piece's play row. Nothing is fetched until the first tap: then the
 * live player mints the maker-only link and plays along the waveform.
 */
export function PiecePlayer({ piece }: { piece: Piece }) {
	const [live, setLive] = useState(false);
	if (live) {
		return <LivePlayer piece={piece} />;
	}
	return (
		<>
			<PlayButton
				onPress={() => {
					playSoftPress();
					setLive(true);
				}}
				playing={false}
			/>
			<Waveform height={WAVE_HEIGHT} peaks={piece.peaks} progress={0} />
			<AppText color="subtle" variant="caption">
				{clock(lengthSec(piece))}
			</AppText>
		</>
	);
}

function LivePlayer({ piece }: { piece: Piece }) {
	const { actions } = usePiecesScreen();
	const p = usePlayback(
		piece._id,
		() => actions.playable(piece._id),
		() => ({ artist: C.lockScreenArtist, title: piece.title ?? C.title })
	);
	const started = useRef(false);
	useEffect(() => {
		if (p.track && !started.current) {
			started.current = true;
			p.toggle();
		}
	}, [p.track, p.toggle]);
	const duration = p.duration || lengthSec(piece);
	const loading = p.track === undefined || (p.track !== null && !p.isLoaded);
	return (
		<>
			{loading && !p.error ? (
				<ActivityIndicator size="small" />
			) : (
				<PlayButton
					onPress={() => {
						playSoftPress();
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
			<AppText color="subtle" variant="caption">
				{clock(p.isPlaying || p.currentTime > 0 ? p.currentTime : duration)}
			</AppText>
		</>
	);
}

function PlayButton({
	playing,
	onPress,
}: {
	playing: boolean;
	onPress: () => void;
}) {
	const ink = useTokenColor("foreground");
	return (
		<PressScale
			accessibilityLabel={playing ? C.pause : C.play}
			accessibilityRole="button"
			hitSlop={10}
			onPress={onPress}
			testID={playing ? "piece-pause" : "piece-play"}
		>
			<Icon color={ink} name={playing ? PAUSE : PLAY} size={GLYPH} />
		</PressScale>
	);
}
