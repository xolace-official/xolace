import { useIsFocused } from "expo-router";
import { useRef, useState } from "react";
import { type TextInputInstance, View, type ViewInstance } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { Presets } from "react-native-pulsar";
import Animated, {
	useAnimatedReaction,
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { AppText } from "@/components/shared/app-text";
import { XolaceFace } from "@/components/xolace-face/xolace-face";
import { fadeUp } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { KEYBOARD_GAP } from "@/lib/keyboard/keyboard-lift-math";
import {
	useKeyboardLift,
	useLiftStyle,
} from "@/lib/keyboard/use-keyboard-lift";
import { COPY } from "../copy";
import { CARET_CLEAR, LAYOUT, useBoardY } from "../layout";
import { FLY, NUDGE } from "../motion";
import { PickedChips } from "../picked-chips";
import { useReflect } from "../reflect-data";
import { useReflectDraw } from "../reflect-draw";
import { BottomBar } from "./bottom-bar";
import { DictationUpsell } from "./dictation-upsell";
import { Question } from "./question";
import { TextureBand } from "./texture-band";
import { useComposeFace } from "./use-compose-face";
import { WritingBox } from "./writing-box";

const W = LAYOUT.write;
const BAR = LAYOUT.bar;
const HEADER_BOTTOM = LAYOUT.header.top + LAYOUT.header.height;
const KEYBOARD_BOTTOM_OFFSET = KEYBOARD_GAP + BAR.height + CARET_CLEAR;

/**
 * "Ask me something else" sits in the gap above the field, so it hardly moves it: the
 * feeling words need that room over the keyboard (`bandFits`). The 1 pt left is the
 * button's reach below it (`REACH`).
 */
const ASK_ELSE_IN_GAP = { marginBottom: 1 - W.gap } as const;
const KEYBOARD_DOWN = 0.01;

export function WriteStage() {
	const { state, actions } = useReflect();
	const { text, picks, listening, nudge, late, take } = state;
	const { reduced, live, liftFrom } = useReflectDraw();
	const y = useBoardY();
	const focused = useIsFocused();
	const lift = useKeyboardLift();
	const liftStyle = useLiftStyle(lift);
	const input = useRef<TextInputInstance | null>(null);
	const boxRef = useRef<ViewInstance | null>(null);
	const boxTop = useSharedValue(0);
	const { face, onWriting } = useComposeFace(focused, text, listening, late);

	/** Over the keyboard with words picked, the button would take the feeling words' room. */
	const [crowded, setCrowded] = useState(false);
	// Only as the keyboard moves: a first pick sends it down, and the button stays put.
	const onKeyboard = (up: boolean) => setCrowded(up && picks.length > 0);
	useAnimatedReaction(
		() => lift.progress.get() > KEYBOARD_DOWN,
		(up, was) => {
			if (up !== was) {
				scheduleOnRN(onKeyboard, up);
			}
		}
	);
	const askElse = state.canAskElse && !crowded;

	const bar = useSharedValue(1);
	const barStyle = useAnimatedStyle(() => ({ opacity: bar.get() }));
	const fadeBar = (to: number) =>
		bar.set(withTiming(to, { duration: FLY.barOutMs, ...PLAY_AS_CHOSEN }));

	const send = () => {
		boxRef.current?.measureInWindow((x, top) => liftFrom.set({ x, y: top }));
		input.current?.blur();
		Presets.propel();
		fadeBar(0);
		if (!actions.send()) {
			fadeBar(1);
		}
	};

	return (
		<View className="flex-1">
			<KeyboardAwareScrollView
				bottomOffset={KEYBOARD_BOTTOM_OFFSET}
				contentContainerStyle={{
					gap: W.gap,
					paddingBottom: lift.rest + BAR.height + CARET_CLEAR,
					paddingHorizontal: W.side,
					paddingTop: W.top - HEADER_BOTTOM,
				}}
				keyboardDismissMode="interactive"
				keyboardShouldPersistTaps="handled"
				showsVerticalScrollIndicator={false}
				style={{ marginTop: y(HEADER_BOTTOM) }}
			>
				<View
					className="flex-row items-center"
					style={[
						{ gap: W.faceGap },
						askElse && picks.length === 0 && ASK_ELSE_IN_GAP,
					]}
				>
					<XolaceFace
						face={face}
						palette={late ? "ember" : undefined}
						size={W.face}
					/>
					<Question askElse={askElse} />
				</View>
				<PickedChips words={picks} />
				<View
					onLayout={(e) =>
						boxTop.set(e.nativeEvent.layout.y + y(HEADER_BOTTOM))
					}
					ref={boxRef}
				>
					<WritingBox
						inputRef={input}
						onWriting={onWriting}
						reduced={reduced}
						running={live && text.length === 0}
					/>
				</View>
				{take.note ? (
					<AppText
						accessibilityLiveRegion="polite"
						className="text-[14px]"
						color="subtle"
						variant="subhead"
					>
						{take.note}
					</AppText>
				) : null}
				{nudge ? (
					<Animated.View entering={fadeUp(0, NUDGE.ms, NUDGE.rise, reduced)}>
						<AppText className="text-[14px]" color="subtle" variant="subhead">
							{late ? COPY.write.nudge.late : COPY.write.nudge.evening}
						</AppText>
					</Animated.View>
				) : null}
			</KeyboardAwareScrollView>

			<TextureBand
				away={text.trim().length > 0 || listening}
				blur={() => input.current?.blur()}
				boxTop={boxTop}
				lift={lift}
			/>

			<Animated.View
				className="absolute"
				style={[
					{ bottom: lift.rest, left: BAR.side, right: BAR.side },
					liftStyle,
					barStyle,
				]}
			>
				<BottomBar onSend={send} onTap={() => input.current?.focus()} />
			</Animated.View>
			<DictationUpsell />
		</View>
	);
}
