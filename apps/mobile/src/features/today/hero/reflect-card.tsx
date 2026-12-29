import { Link, useIsFocused } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, View } from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";
import { canAppleZoom } from "@/lib/apple-zoom";
import { COPY } from "../copy";
import { PILL_SLOT } from "../header/today-header";
import { useToday } from "../today-data";
import { useOnScreen, useShown, useTodayFrame } from "../today-frame";
import { cardA11yHint, cardFace, cardWords } from "../today-model";
import { CardA11y, type Frame, sameFrame } from "./card-a11y";
import { CardBody } from "./card-body";
import { CardLight } from "./card-light";
import { Choices } from "./choices";
import { DOORS, doorsCopy, HERO } from "./hero-model";
import { HeroPressable } from "./hero-pressable";
import { useHold } from "./use-hold";

const FALLBACK_H = 230;

export function ReflectCard() {
	const { state, actions } = useToday();
	const { live, reduced, low } = useTodayFrame();
	const late = state.phase === "late";
	const { mode, reflect } = state.card;
	const idle = mode === "idle";
	const face = cardFace(mode);
	const { monthPrompt, prompt } = cardWords({
		draftWaiting: state.card.draftWaiting,
		mode,
		monthPrompt: state.card.monthPrompt,
		phase: state.phase,
	});
	const doors = doorsCopy(DOORS);
	const hold = useHold(reduced, idle);
	const focused = useIsFocused();
	const [size, setSize] = useState<{ w: number; h: number } | null>(null);
	const [input, setInput] = useState<Frame | null>(null);
	const [mic, setMic] = useState<Frame | null>(null);

	const { chosen, unchoose, release, rest } = hold;
	// biome-ignore lint/plugin/no-unreasoned-effect: puts the chosen card down (its hold animation) when Today loses focus or the card leaves idle.
	useEffect(() => {
		if (!(focused && idle) && chosen) {
			unchoose();
		}
	}, [focused, idle, chosen, unchoose]);
	// biome-ignore lint/plugin/no-unreasoned-effect: rests the card's hold animation while Today is in front, and releases it when it isn't.
	useEffect(() => {
		if (focused) {
			rest();
		} else {
			release();
		}
	}, [focused, release, rest]);

	const cardRef = useRef<ComponentRef<typeof View>>(null);
	const refocus = useRef<ReturnType<typeof setTimeout>>(undefined);
	// biome-ignore lint/plugin/no-unreasoned-effect: clears the refocus timer on unmount.
	useEffect(() => () => clearTimeout(refocus.current), []);
	const writeInstead = () => {
		unchoose();
		clearTimeout(refocus.current);
		refocus.current = setTimeout(() => {
			if (cardRef.current) {
				AccessibilityInfo.sendAccessibilityEvent(cardRef.current, "focus");
			}
		}, HERO.bodyOutMs);
	};

	const top = useSharedValue(0);
	const onScreen = useOnScreen(top, size?.h ?? FALLBACK_H);
	const shown = useShown(onScreen);
	const running = live && shown;
	const bodyStyle = useAnimatedStyle(() => ({ opacity: hold.body.get() }));
	const scaleStyle = useAnimatedStyle(() => ({
		transform: [{ scale: hold.scale.get() }],
	}));
	const placeholders = late
		? COPY.card.placeholders.late
		: COPY.card.placeholders.day;

	return (
		<View
			className="mx-4"
			onLayout={(e) => top.set(e.nativeEvent.layout.y)}
			style={{
				marginTop: (late ? HERO.marginTopLate : HERO.marginTop) - PILL_SLOT,
			}}
		>
			<Link
				asChild
				href={reflect}
				onPress={(e) => {
					if (!hold.tapAllowed()) {
						e.preventDefault();
						return;
					}
					hold.sweep();
					actions.pressReflect();
				}}
			>
				<Link.Trigger withAppleZoom={!reduced && canAppleZoom()}>
					<HeroPressable
						hold={hold}
						onLayout={(e) => {
							const { width: w, height: h } = e.nativeEvent.layout;
							if (!size || size.w !== w || size.h !== h) {
								setSize({ h, w });
							}
						}}
					>
						{size ? (
							<CardLight
								breathing={running}
								h={size.h}
								late={late}
								low={low}
								reduced={reduced}
								rim={hold.rim}
								rimOpacity={hold.rimOpacity}
								w={size.w}
							/>
						) : null}
						<Animated.View
							className="gap-4.5"
							pointerEvents={chosen ? "none" : "auto"}
							style={[
								{
									paddingBottom: HERO.pad.bottom,
									paddingHorizontal: HERO.pad.x,
									paddingTop: HERO.pad.top,
								},
								bodyStyle,
							]}
						>
							<CardBody
								doors={face ? null : DOORS}
								hint={face?.hint ?? doors.hint}
								late={late}
								mode={mode}
								monthPrompt={monthPrompt}
								onInput={(f) => !sameFrame(input, f) && setInput(f)}
								onMic={(f) => !sameFrame(mic, f) && setMic(f)}
								phase={state.phase}
								placeholders={placeholders}
								prompt={prompt}
								reduced={reduced}
								running={running}
							/>
						</Animated.View>
					</HeroPressable>
				</Link.Trigger>
			</Link>
			{/* Outside the touch surface, where VoiceOver can reach them (card-a11y). */}
			<Animated.View
				className="absolute inset-0"
				pointerEvents="box-none"
				style={scaleStyle}
			>
				{chosen ? <Choices onBack={writeInstead} /> : null}
				{!chosen && size && (!idle || (input && mic)) ? (
					<CardA11y
						card={{ height: size.h, width: size.w, x: 0, y: 0 }}
						cardRef={cardRef}
						doorsAction={doors.action}
						field={
							idle && input && mic
								? {
										input,
										label: placeholders[0].replace("…", ""),
										mic: { ...mic, x: input.x + mic.x, y: input.y + mic.y },
									}
								: undefined
						}
						hint={cardA11yHint(mode, doors.a11yHint)}
						onDoors={idle ? hold.chooseFromA11y : undefined}
						prompt={
							monthPrompt ? `${COPY.card.monthLabel}. ${monthPrompt}` : prompt
						}
					/>
				) : null}
			</Animated.View>
		</View>
	);
}
