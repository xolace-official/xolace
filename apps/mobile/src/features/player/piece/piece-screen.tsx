import { Link, usePreventZoomTransitionDismissal } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useState } from "react";
import { View } from "react-native";
import { canAppleZoom } from "@/lib/apple-zoom";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { CloseButton } from "../chrome/close-button";
import { SleepTimerButton } from "../chrome/sleep-timer-button";
import { Transport } from "../controls/transport";
import { VolumeRow } from "../controls/volume-row";
import { LyricsToggle } from "../lyrics/lyrics-toggle";
import { LyricsView } from "../lyrics/lyrics-view";
import { usePlayer, usePlayerClock } from "../player-data";
import { fromCover, P } from "../player-metrics";
import { showsLength } from "../player-model";
import { PlayheadSync } from "../scrub/playhead-sync";
import { ScrubLine } from "../scrub/scrub-line";
import { TimeRow } from "../scrub/time-row";
import { usePlayhead } from "../scrub/use-playhead";
import { Waveform } from "../scrub/waveform";
import { PlayerBackdrop } from "../stage/player-backdrop";
import { PlayerCover } from "../stage/player-cover";
import { PlayerError } from "../stage/player-error";
import { PlayerFoot } from "../stage/player-foot";
import { PlayerHeader } from "../stage/player-header";
import { useStageFrame } from "../stage/use-stage-frame";

/** What the lyrics leave clear above the title. */
const ABOVE_TITLE = 16;
/** The cover's square, or the lyrics in its place, down to just above the title. */
const STAGE_H = fromCover(P.labelTop) - ABOVE_TITLE;
/** The sleep timer's edge when the lyrics switch holds the corner. */
const BESIDE_TOGGLE = P.glassSide + P.glass + P.glassGap;

/**
 * One of the maker's pieces in Xolace's full-screen player (#1006): the
 * library player's stage, transport and scrub, pushed (zoomed from the
 * card's cover on iOS 18+) rather than slid up, and for a sung piece its
 * lyrics in the cover's place, switched at the edge with the sleep timer
 * beside them.
 */
export function PieceScreen() {
	const { state } = usePlayer();
	const { duration } = usePlayerClock();
	const reduced = useEffectiveReducedMotion();
	const head = usePlayhead();
	const { stageTop, glassTop } = useStageFrame();
	const [lyricsOn, setLyricsOn] = useState(true);
	const { track, status, repeat } = state;
	const failed = status === "error" || status === "gone";
	const showLyrics = !!track?.lyrics && lyricsOn;
	// The zoom's swipe-down dismissal would take the lyrics' scroll: it may
	// begin only above them. Without a zoom there is nothing to keep it from.
	usePreventZoomTransitionDismissal(
		showLyrics && !reduced && canAppleZoom()
			? { unstable_dismissalBoundsRect: { maxY: stageTop } }
			: undefined
	);

	return (
		<View
			className="flex-1 overflow-hidden bg-player-scrim"
			testID="piece-player"
		>
			<StatusBar hidden={false} style="light" />
			<PlayerBackdrop tint={track?.tint} />
			<View
				className="absolute inset-x-0"
				pointerEvents="box-none"
				style={{ height: P.boardH, top: stageTop }}
			>
				{failed ? (
					<PlayerError />
				) : (
					<>
						<PlayheadSync head={head} />
						{/* The zoom lands on the stage. Whatever sits inside its target drops
						    out of the accessibility tree, so the target only marks the spot. */}
						<Link.AppleZoomTarget>
							<View
								accessibilityElementsHidden
								className="absolute inset-x-0 top-0"
								importantForAccessibility="no-hide-descendants"
								pointerEvents="none"
								style={{ height: STAGE_H }}
							/>
						</Link.AppleZoomTarget>
						<View
							className="items-center self-stretch"
							style={{ height: STAGE_H }}
						>
							{showLyrics ? (
								<LyricsView reduced={reduced} />
							) : (
								<PlayerCover head={head} reduced={reduced} />
							)}
						</View>
						<PlayerHeader />
						{track?.peaks ? (
							<Waveform
								duration={duration}
								head={head}
								peaks={track.peaks}
								reduced={reduced}
							/>
						) : (
							<ScrubLine
								disabled={!track}
								duration={duration}
								head={head}
								reduced={reduced}
							/>
						)}
						<TimeRow
							duration={duration}
							head={head}
							showLength={!!track && showsLength(track, repeat)}
						/>
						<Transport reduced={reduced} />
						<VolumeRow />
						<PlayerFoot />
					</>
				)}
			</View>
			<CloseButton top={glassTop} />
			{track && !failed ? (
				<SleepTimerButton
					reduced={reduced}
					right={track.lyrics ? BESIDE_TOGGLE : P.glassSide}
					top={glassTop}
				/>
			) : null}
			{track?.lyrics && !failed ? (
				<LyricsToggle on={lyricsOn} onChange={setLyricsOn} top={glassTop} />
			) : null}
		</View>
	);
}
