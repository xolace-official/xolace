import MaskedView from "@react-native-masked-view/masked-view";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useRef, useState } from "react";
import {
	Platform,
	Pressable,
	ScrollView,
	type ScrollViewInstance,
	useWindowDimensions,
	View,
} from "react-native";
import { AppText } from "@/components/shared/app-text";
import { tap } from "@/lib/haptics";
import { PLAYER_COPY } from "../copy";
import { usePlayer, usePlayerClock } from "../player-data";
import { P } from "../player-metrics";
import { LyricLine } from "./lyric-line";
import { currentRow, lyricRows, lyricsMeasure } from "./lyrics-model";

const MS_PER_S = 1000;
/** After a browse, the lyrics wait this long before following the music again. */
const RESUME_FOLLOW_MS = 2000;
/** How far the rows fade out at the top and bottom of the view. */
const FADE = 0.18;
const MASK = [
	"rgba(0,0,0,0)",
	"rgba(0,0,0,1)",
	"rgba(0,0,0,1)",
	"rgba(0,0,0,0)",
] as const;
const MASK_AT = [0, FADE, 1 - FADE, 1] as const;

interface Spot {
	h: number;
	y: number;
}

/**
 * A sung piece's lyrics (#1006): phrase rows that follow the music with the
 * current one in focus and centred. Scrolling them pauses the follow until
 * the reader lets go for a moment; tapping a row plays from it. Reduced, the
 * follow jumps and the focus changes without fading. The rows shorten and
 * spread as the reader's text grows. Every row keeps one weight and focus
 * is opacity alone: a weight change would rewrap the row and move the
 * rows below it in the middle of a glide.
 */
export function LyricsView({ reduced }: { reduced: boolean }) {
	const { state, actions } = usePlayer();
	const { position } = usePlayerClock();
	const { fontScale } = useWindowDimensions();
	const { rowChars, rowGap } = lyricsMeasure(fontScale);
	const rows = lyricRows(state.track?.lyrics ?? [], rowChars);
	const active = currentRow(rows, actions.settled(position) * MS_PER_S);
	const scroll = useRef<ScrollViewInstance>(null);
	const spots = useRef(new Map<string, Spot>());
	// Bumped whenever a row lands somewhere new (the first layout, the padding
	// arriving with the view's height, a row rewrapping), so the follow re-aims.
	const [laidOut, setLaidOut] = useState(0);
	const [viewH, setViewH] = useState(0);
	const [browsing, setBrowsing] = useState(false);
	const resume = useRef<ReturnType<typeof setTimeout> | null>(null);
	const shown = useRef<boolean>(false);
	// The row the last follow aimed at, and whether the next one ends a browse:
	// those glide; a re-aim because the rows moved (a rewrap, the height
	// arriving) jumps.
	const aimedAt = useRef<string | undefined>(undefined);
	const resuming = useRef<boolean>(false);

	const stopTimer = () => {
		if (resume.current) {
			clearTimeout(resume.current);
			resume.current = null;
		}
	};
	const letGo = () => {
		stopTimer();
		resume.current = setTimeout(() => {
			resuming.current = true;
			setBrowsing(false);
		}, RESUME_FOLLOW_MS);
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: unmount-only cleanup; stopTimer reads only the resume ref.
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the resume timer on unmount.
	useEffect(() => stopTimer, []);

	const focusKey = rows[Math.max(active, 0)]?.key;
	// biome-ignore lint/plugin/no-unreasoned-effect: scrolls the lyrics (the scroll view) to the line sung.
	useEffect(() => {
		const spot = focusKey ? spots.current.get(focusKey) : undefined;
		if (browsing || !spot || laidOut === 0 || viewH === 0) {
			return;
		}
		// The first follow lands at once; after that a new row, or the end of a
		// browse, glides unless reduced.
		const moved = aimedAt.current !== focusKey || resuming.current;
		scroll.current?.scrollTo({
			animated: shown.current && moved && !reduced,
			y: spot.y + spot.h / 2 - viewH / 2,
		});
		shown.current = true;
		aimedAt.current = focusKey;
		resuming.current = false;
	}, [focusKey, browsing, laidOut, viewH, reduced]);

	const list = (
		<ScrollView
			contentContainerStyle={{
				gap: rowGap,
				paddingHorizontal: P.side,
				paddingVertical: viewH / 2,
			}}
			onLayout={(e) => setViewH(e.nativeEvent.layout.height)}
			// iOS also reports momentum for the follow's own animated scroll:
			// only a reader's drag arms the resume.
			onMomentumScrollBegin={() => browsing && stopTimer()}
			onMomentumScrollEnd={() => browsing && letGo()}
			onScrollBeginDrag={() => {
				stopTimer();
				setBrowsing(true);
			}}
			onScrollEndDrag={letGo}
			ref={scroll}
			scrollEventThrottle={16}
			showsVerticalScrollIndicator={false}
			style={{ flex: 1 }}
			testID="piece-lyrics"
		>
			{rows.map((row, i) => (
				<Pressable
					accessibilityHint={PLAYER_COPY.piece.lineHint}
					accessibilityLabel={row.text}
					accessibilityRole="button"
					accessibilityState={{ selected: i === active }}
					key={row.key}
					onLayout={(e) => {
						const { y, height } = e.nativeEvent.layout;
						const was = spots.current.get(row.key);
						if (was?.y === y && was.h === height) {
							return;
						}
						spots.current.set(row.key, { h: height, y });
						if (rows.every((r) => spots.current.has(r.key))) {
							setLaidOut((n) => n + 1);
						}
					}}
					onPress={() => {
						stopTimer();
						resuming.current = browsing;
						setBrowsing(false);
						tap();
						actions.seek(row.startMs / MS_PER_S);
						// It plays from there: a paused piece starts, a playing one keeps on.
						if (!state.playing) {
							actions.toggle();
						}
					}}
					testID={`lyric-${i}`}
				>
					<LyricLine
						distance={active < 0 ? i + 1 : Math.abs(i - active)}
						reduced={reduced}
					>
						<AppText
							className="text-[24px] text-player-ink leading-[30px] tracking-[-0.3px]"
							variant="title"
							weight="bold"
						>
							{row.text}
						</AppText>
					</LyricLine>
				</Pressable>
			))}
		</ScrollView>
	);

	return (
		<View className="flex-1 self-stretch">
			{Platform.OS === "ios" ? (
				<MaskedView
					maskElement={
						<LinearGradient
							colors={MASK}
							locations={MASK_AT}
							style={{ flex: 1 }}
						/>
					}
					style={{ flex: 1 }}
				>
					{list}
				</MaskedView>
			) : (
				list
			)}
		</View>
	);
}
