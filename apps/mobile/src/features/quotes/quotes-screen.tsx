import { PixelRatio, View } from "react-native";
import {
	GestureDetector,
	useExclusiveGestures,
	useLongPressGesture,
	useTapGesture,
} from "react-native-gesture-handler";
import { useStore } from "zustand";
import { ScreenStatusBar } from "@/components/shared/screen-status-bar";
import { useFixedFaces } from "@/design/fonts";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { QuoteBackground } from "./background/quote-background";
import { useAmbientSound } from "./background/use-ambient-sound";
import { QuoteChrome } from "./chrome/quote-chrome";
import { useQuoteInk } from "./chrome/quote-ink";
import { QuoteMotionContext, T } from "./motion/quote-motion";
import { QuoteUiContext, useOpenQuoteUi } from "./motion/quote-ui";
import { useQuoteChoreo } from "./motion/use-quote-choreo";
import { useQuoteHandlers } from "./motion/use-quote-handlers";
import { loopState, loopsMayMove, quoteType, soundPlays } from "./quotes-model";
import { useQuotesScreen } from "./quotes-screen-data";
import { QuoteSheets } from "./sheets/quote-sheets";
import { QuoteStage } from "./stage/quote-stage";

export function QuotesScreen() {
	const value = useQuotesScreen();
	const { state } = value;
	const store = useOpenQuoteUi(state.initialUi);
	const ui = useStore(store);
	const reduced = useEffectiveReducedMotion();
	const faces = useFixedFaces("poster-medium", "poster-semi");
	const inks = useQuoteInk();
	const h = useQuoteHandlers(value, store);
	const b = state.background;
	const ink = inks.inks[b.ink];
	const text = state.quote?.text ?? "";
	const words = text ? text.split(" ").length : 0;
	const type = quoteType(text, PixelRatio.getFontScale());
	const { motion, shownSheet } = useQuoteChoreo({
		arrive: state.status === "ready" && faces,
		clear: ui.clear,
		reduced,
		view: ui.view,
		words,
	});
	const loop = loopState({
		active: state.active,
		kind: b.kind,
		lowPower: state.lowPower,
		paused: ui.paused,
		reduced,
		sharing: ui.view === "share",
	});
	useAmbientSound(
		b.audioUrl,
		soundPlays({
			hasAudio: Boolean(b.audioUrl),
			playing: loop.playing,
			soundOn: state.soundOn,
		})
	);

	const hold = useLongPressGesture({
		minDuration: T.longPress,
		onActivate: h.hold,
		runOnJS: true,
	});
	const tap = useTapGesture({ onActivate: h.tap, runOnJS: true });
	const hit = useExclusiveGestures(hold, tap);

	return (
		<QuoteUiContext value={store}>
			<QuoteMotionContext value={motion}>
				<View className="flex-1 bg-black">
					<ScreenStatusBar style={b.ink === "dark" ? "dark" : "light"} />
					<QuoteBackground
						answered={state.backgroundSettled}
						background={b}
						play={loop.playing}
					/>
					<GestureDetector gesture={hit}>
						<View accessible={false} className="absolute inset-0" />
					</GestureDetector>
					{faces && (
						<QuoteStage
							ink={ink}
							lineHeight={type.lineHeight}
							onDouble={h.double}
							onGate={h.plusReason}
							onHold={h.hold}
							onRetry={h.retry}
							onTap={h.tap}
							reason={state.reason}
							shadowColor={inks.shadowColor}
							size={type.size}
							status={state.status}
							text={text}
							title={state.quote?.title}
						/>
					)}
					<QuoteChrome
						h={h}
						ink={ink}
						moving={loop.moving}
						reduced={reduced}
						words={words}
					/>
					<QuoteSheets
						h={h}
						ink={ink}
						inks={inks}
						moving={loopsMayMove({ lowPower: state.lowPower, reduced })}
						reduced={reduced}
						shownSheet={shownSheet}
					/>
				</View>
			</QuoteMotionContext>
		</QuoteUiContext>
	);
}
