import { DISPLAY_NAME_MAX_CODE_POINTS } from "@xolace/backend/shared";
import { useEffect, useEffectEvent, useState } from "react";
import { Keyboard, TextInput, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import { useKeyboardState } from "react-native-keyboard-controller";
import Animated, { FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { scheduleOnRN } from "react-native-worklets";
import { AppText } from "@/components/shared/app-text";
import { shortFade } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import type { Spot } from "@/features/intake/v2/cards/layout";
import { INTAKE_COPY } from "@/features/intake/v2/copy";
import { useIntake } from "@/features/intake/v2/intake-data";
import {
	NameFoot,
	NAME_SIDE as SIDE,
} from "@/features/intake/v2/name/name-foot";
import { selectionColors } from "@/features/intake/v2/selection";
import { NOON } from "@/lib/day-phase";
import { useTokenColors } from "@/lib/use-token-color";

const COPY = INTAKE_COPY.name;
const GONE_MS = 180;
const gone = FadeOut.duration(GONE_MS).reduceMotion(
	PLAY_AS_CHOSEN.reduceMotion
);
const EVENING = 17;
const SWIPE = 44;
const MIN_FOOT = 16;
const FLUX_GAP = 18;
const NAME_MAX = 76;
const NAME_MIN = 18;
/** A letter's width next to its height in the display face, a little on the wide side. */
const LETTER = 0.6;
const SHORT_NAME = 12;
/** Long enough to read the greeting back before the next step. */
const MET_MS = 1300;

function greetingNow() {
	const hour = new Date().getHours();
	if (hour < NOON) {
		return COPY.greetings.morning;
	}
	return hour < EVENING ? COPY.greetings.afternoon : COPY.greetings.evening;
}

const lengthOf = (name: string) => [...name].length;

/** As big as the line has room for, so the field leaves the system text size out of it. */
const nameSize = (name: string, width: number) =>
	Math.max(
		NAME_MIN,
		Math.min(
			NAME_MAX,
			Math.floor(width / (LETTER * Math.max(lengthOf(name), 1)))
		)
	);

interface Props {
	flux: Spot;
	/** Shows the idea that many along from this one. */
	onShift: (by: number) => void;
}

/** Their name in the greeting they will see every day. */
export function NameStep({ flux, onShift }: Props) {
	const { actions, state } = useIntake();
	const insets = useSafeAreaInsets();
	const { width } = useWindowDimensions();
	const [ink, ink2, wash] = useTokenColors([
		"intake-photo-ink",
		"intake-photo-ink-2",
		"intake-photo-selection",
	]);
	const [greeting] = useState(greetingNow);
	const typing: boolean = useKeyboardState((keyboard) => keyboard.isVisible);

	const name = state.name.trim();
	const [met, setMet] = useState(false);
	const busy = met || state.step === "done";
	const hello = busy ? COPY.met : greeting;
	const blocked = busy || name.length === 0;
	const foot = Math.max(insets.bottom, MIN_FOOT);
	const size = nameSize(state.name || COPY.placeholder, width - SIDE * 2);
	const keep = () => {
		if (!blocked) {
			Keyboard.dismiss();
			setMet(true);
		}
	};
	const onMet = useEffectEvent(() => {
		setMet(false);
		actions.keepName();
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that holds the greeting before the name is kept.
	useEffect(() => {
		if (!met) {
			return;
		}
		const timer = setTimeout(() => onMet(), MET_MS);
		return () => clearTimeout(timer);
	}, [met]);

	const swipe = usePanGesture({
		activeOffsetX: [-SWIPE / 2, SWIPE / 2],
		enabled: !(busy || typing),
		onDeactivate: (e) => {
			if (!e.canceled && Math.abs(e.translationX) > SWIPE) {
				scheduleOnRN(onShift, e.translationX < 0 ? 1 : -1);
			}
		},
	});

	return (
		<View className="flex-1">
			<GestureDetector gesture={swipe}>
				<View
					className="flex-1 items-center"
					style={{
						paddingHorizontal: SIDE,
						paddingTop: flux.top + flux.size + FLUX_GAP,
					}}
				>
					{/* One line at any text size, or the keyboard's button would cover the name. */}
					<AppText
						adjustsFontSizeToFit
						center
						className="text-[28px] text-intake-photo-ink leading-9"
						numberOfLines={1}
						variant="compose"
						weight="medium"
					>
						{hello}
					</AppText>
					<TextInput
						{...selectionColors(ink, wash)}
						accessibilityLabel={COPY.field}
						allowFontScaling={false}
						autoCapitalize="words"
						autoCorrect={false}
						className="h-24 self-stretch p-0 text-center font-display-bold text-intake-photo-ink"
						editable={!busy}
						enablesReturnKeyAutomatically
						maxLength={DISPLAY_NAME_MAX_CODE_POINTS}
						onChangeText={actions.rename}
						onSubmitEditing={keep}
						placeholder={COPY.placeholder}
						placeholderTextColor={ink2}
						returnKeyType="done"
						selectTextOnFocus
						style={{ fontSize: size }}
						testID="intake-name"
						value={state.name}
					/>
					{busy || typing ? null : (
						<Animated.View entering={shortFade()} exiting={gone}>
							<AppText
								accessibilityRole="header"
								center
								className="mt-3 text-intake-photo-ink"
								variant="headline"
							>
								{COPY.ask}
							</AppText>
							<AppText
								center
								className="mt-1.5 px-4 text-intake-photo-ink-2"
								variant="subhead"
							>
								{COPY.hint}
							</AppText>
						</Animated.View>
					)}
				</View>
			</GestureDetector>
			{busy ? null : (
				<NameFoot
					disabled={name.length === 0}
					foot={foot}
					label={
						name && lengthOf(name) <= SHORT_NAME ? COPY.callMe(name) : COPY.keep
					}
					onKeep={keep}
					onShuffle={typing ? null : () => onShift(1)}
				/>
			)}
		</View>
	);
}
