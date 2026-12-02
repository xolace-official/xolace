// PROTOTYPE (#986): how a piece looks while it's made and once it plays. Throwaway.
import { useEffect, useRef, useState } from "react";
import { ScrollView, type ScrollViewInstance, View } from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withRepeat,
	withTiming,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { playSoftPress } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";
import { Cover } from "../parts";
import { PlayerLink } from "./player-link";
import {
	type Length,
	type MakerPiece,
	priceOf,
	removePiece,
	takeWordsBack,
} from "./store";

const BARS = 48;
const peaks = (seed: string) => {
	let x = [...seed].reduce((a, c) => a + c.charCodeAt(0), 7);
	return Array.from({ length: BARS }, () => {
		x = (x * 16_807) % 2_147_483_647;
		return 0.25 + 0.75 * ((x % 1000) / 1000);
	});
};

/** Fake playback clock: the prototype plays no audio. */
export function usePlayback(durationSec: number) {
	const [at, setAt] = useState(0);
	const [playing, setPlaying] = useState(false);
	useEffect(() => {
		if (!playing) {
			return;
		}
		const id = setInterval(
			() =>
				setAt((t) => {
					if (t + 1 >= durationSec) {
						setPlaying(false);
						return 0;
					}
					return t + 1;
				}),
			1000
		);
		return () => clearInterval(id);
	}, [playing, durationSec]);
	return { at, playing, seek: setAt, toggle: () => setPlaying((p) => !p) };
}

export const clock = (s: number) =>
	`${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function Waveform({
	seed,
	progress,
	height = 28,
}: {
	seed: string;
	progress: number;
	height?: number;
}) {
	const on = useTokenColor("foreground");
	const off = useTokenColor("subtle");
	const p = peaks(seed);
	return (
		<View className="flex-1 flex-row items-center gap-[2px]" style={{ height }}>
			{p.map((v, i) => (
				<View
					key={i}
					style={{
						backgroundColor: i / BARS <= progress ? on : off,
						borderRadius: 2,
						flex: 1,
						height: v * height,
						opacity: i / BARS <= progress ? 1 : 0.5,
					}}
				/>
			))}
		</View>
	);
}

/** The wait: a soft shimmer across where the waveform will be. */
export function MakingShimmer({ height = 28 }: { height?: number }) {
	const reduced = useEffectiveReducedMotion();
	const x = useSharedValue(0);
	useEffect(() => {
		if (!reduced) {
			x.set(withRepeat(withTiming(1, { duration: 1600 }), -1, true));
		}
	}, [reduced, x]);
	const style = useAnimatedStyle(() => ({ opacity: 0.35 + 0.4 * x.get() }));
	return (
		<Animated.View
			className="flex-1 rounded-full bg-surface-secondary"
			style={[{ height }, style]}
		/>
	);
}

export function statusLine(p: MakerPiece) {
	if (p.status === "waiting") {
		return "Waiting to start";
	}
	if (p.status === "making") {
		return "Being made · about a minute";
	}
	return [p.length, p.lyrics ? "With lyrics" : "Instrumental"].join(" · ");
}

/** A piece in the thread (variant A): words asked for, cover + title, then the waveform. */
export function ThreadCard({ piece }: { piece: MakerPiece }) {
	const pb = usePlayback(piece.durationSec);
	const ink = useTokenColor("foreground");
	const ready = piece.status === "ready";
	if (piece.status === "failed") {
		return <FailedCard piece={piece} />;
	}
	return (
		<View className="gap-2.5 py-3">
			<AppText color="muted" numberOfLines={2} variant="footnote">
				{piece.description}
			</AppText>
			<PlayerLink id={piece.id} ready={ready}>
				<PressScale
					className="flex-row items-center gap-3"
					disabled={!ready}
					onPress={playSoftPress}
				>
					<Cover piece={piece} size={56} />
					<View className="flex-1 gap-0.5">
						<AppText numberOfLines={1} variant="body" weight="semibold">
							{piece.title}
						</AppText>
						<AppText color="subtle" variant="caption">
							{statusLine(piece)}
						</AppText>
					</View>
				</PressScale>
			</PlayerLink>
			<View className="h-11 flex-row items-center gap-3 rounded-full bg-surface px-3">
				{ready ? (
					<>
						<PressScale
							accessibilityLabel={pb.playing ? "Pause" : "Play"}
							onPress={pb.toggle}
						>
							<Icon
								color={ink}
								name={pb.playing ? "pause.fill" : "play.fill"}
								size={16}
							/>
						</PressScale>
						<Waveform progress={pb.at / piece.durationSec} seed={piece.id} />
						<AppText color="subtle" variant="caption">
							{clock(pb.playing || pb.at ? pb.at : piece.durationSec)}
						</AppText>
					</>
				) : (
					<MakingShimmer height={20} />
				)}
			</View>
		</View>
	);
}

/** A piece that didn't come through: the hold is released and the maker's words come
 * back on a tap. Nothing is made again until they tap generate. */
function FailedCard({ piece }: { piece: MakerPiece }) {
	const ink = useTokenColor("foreground");
	const muted = useTokenColor("muted");
	return (
		<View className="gap-2.5 py-3">
			<AppText color="muted" numberOfLines={2} variant="footnote">
				{piece.description}
			</AppText>
			<View className="flex-row items-center gap-3">
				<View style={{ opacity: 0.4 }}>
					<Cover piece={piece} size={56} />
				</View>
				<View className="flex-1 gap-0.5">
					<AppText variant="body" weight="semibold">
						That one didn't come through
					</AppText>
					<AppText color="subtle" variant="caption">
						{`Your ${priceOf(piece.durationSec as Length)} credits are back.`}
					</AppText>
				</View>
				<PressScale
					accessibilityLabel="Remove"
					hitSlop={10}
					onPress={() => removePiece(piece.id)}
				>
					<Icon color={muted} name="xmark" size={12} />
				</PressScale>
			</View>
			<PressScale
				className="h-11 flex-row items-center justify-center gap-2 rounded-full bg-surface"
				onPress={() => {
					playSoftPress();
					takeWordsBack(piece.id);
				}}
			>
				<Icon
					color={ink}
					name="arrow.uturn.backward"
					size={13}
					weight="semibold"
				/>
				<AppText variant="callout" weight="semibold">
					Use these words
				</AppText>
			</PressScale>
		</View>
	);
}

/** Lyrics while it plays (oyelo's view): the active line centred, tap a line to seek. */
export function LyricsView({
	lyrics,
	at,
	durationSec,
	onSeek,
}: {
	lyrics: string;
	at: number;
	durationSec: number;
	onSeek: (s: number) => void;
}) {
	const lines = lyrics.split("\n");
	const per = durationSec / lines.length;
	const active = Math.min(lines.length - 1, Math.floor(at / per));
	const ref = useRef<ScrollViewInstance>(null);
	const LINE = 40;
	useEffect(() => {
		ref.current?.scrollTo({ animated: true, y: active * LINE });
	}, [active]);
	return (
		<ScrollView
			className="max-h-48"
			contentContainerStyle={{ paddingVertical: 76 }}
			ref={ref}
			showsVerticalScrollIndicator={false}
		>
			{lines.map((l, i) => (
				<PressScale
					key={`${i}-${l}`}
					onPress={() => onSeek(Math.ceil(i * per))}
				>
					<AppText
						className="text-center"
						color={i === active ? "foreground" : "subtle"}
						style={{ height: LINE, opacity: i === active ? 1 : 0.55 }}
						variant="headline"
						weight={i === active ? "bold" : undefined}
					>
						{l}
					</AppText>
				</PressScale>
			))}
		</ScrollView>
	);
}
