import { useWindowDimensions } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AnimatedAppText, AppText } from "@/components/shared/app-text";
import { PressScale } from "@/components/shared/press-scale";
import { LANDING_COPY, STORY } from "../copy";
import {
	CONTROL_MIN_SCALE,
	CONTROLS_BOTTOM,
	controlStack,
} from "../first-run-layout";
import {
	clamp,
	ease,
	fs,
	lerp,
	mixRGB,
	type Stage,
	seg,
} from "../first-run-motion";
import { CALL_COLORS, css } from "../first-run-palette";
import { CHANGE_MS, onCards } from "./story-bars";
import {
	ageB,
	ageT,
	LANDING,
	NB,
	OPEN,
	offSeat,
	type SEng,
} from "./story-scene";

const SIDE = 24;
const CALL = { h: 56, line: 22, pad: 20 } as const;
const ACCOUNT = { h: 44, line: 20, pad: 12 } as const;
const CONTROLS = { gap: 8, top: 700 } as const;
/** On the cards the button sits lower, where the account link was. */
const CARD_DROP = 36;
const FADE_RM = 200;

/** 1 on the last card, where the button fills in: it's the only thing left to do. */
function filled(e: SEng) {
	"worklet";
	const p = e.rm ? 1 : ease(seg(ageB(e), 0, CHANGE_MS));
	if (e.beat === NB - 1) {
		return e.prev === e.beat ? 1 : p;
	}
	return e.prev === NB - 1 ? 1 - p : 0;
}

/** A control of the landing coming in `at` ms into the opening. */
function arriving(e: SEng, at: number) {
	"worklet";
	const t = ageT(e);
	return e.rm ? clamp(t / FADE_RM) : ease(seg(t, at, at + 600));
}

interface Props {
	beat: number;
	eng: SharedValue<SEng>;
	hidden: boolean;
	/** The landing's button starts the story; on a card it opens the seat. */
	onNext: () => void;
	onSeat: () => void;
	stage: Stage;
}

/** The first run's one main button, and the landing's way past it for people with an account. */
export function StoryControls({
	beat,
	eng,
	hidden,
	onNext,
	onSeat,
	stage,
}: Props) {
	const landing = beat === LANDING;
	const [call, account] = controlStack(
		CONTROLS.top,
		CONTROLS.gap,
		CONTROLS_BOTTOM,
		[CALL, ACCOUNT],
		useWindowDimensions().fontScale
	);
	const box = useAnimatedStyle(() => {
		const e = eng.get();
		const k = onCards(e);
		const solid = filled(e);
		const { light, ember } = CALL_COLORS;
		const t = (ageT(e) - OPEN.cta) / 1000;
		const rise = e.rm || k > 0 ? 0 : 16 * (1 - fs(t, 10.95, 0.913));
		return {
			backgroundColor: css(
				mixRGB(light, ember, k),
				lerp(lerp(1, 0.1, k), 1, solid)
			),
			borderColor: css(ember, 0.5 * k * (1 - solid)),
			opacity: offSeat(e) * Math.max(k, arriving(e, OPEN.cta)),
			transform: [{ translateY: CARD_DROP * k + rise }],
		};
	});
	const comeIn = useAnimatedStyle(() => ({
		opacity: 1 - clamp(onCards(eng.get()) * 2),
	}));
	const pullUp = useAnimatedStyle(() => {
		const e = eng.get();
		const { dark, ember } = CALL_COLORS;
		return {
			color: css(mixRGB(ember, dark, filled(e))),
			opacity: clamp(onCards(e) * 2 - 1),
		};
	});
	const link = useAnimatedStyle(() => {
		const e = eng.get();
		return {
			opacity:
				arriving(e, OPEN.account) * (1 - clamp(onCards(e) * 2)) * offSeat(e),
		};
	});
	const line = {
		adjustsFontSizeToFit: true,
		maxFontSizeMultiplier: call.max,
		minimumFontScale: CONTROL_MIN_SCALE,
		numberOfLines: 1,
		variant: "body",
		weight: "semibold",
	} as const;
	const edge = { left: SIDE + stage.inset, right: SIDE + stage.inset };
	return (
		<>
			<Animated.View
				accessibilityElementsHidden={hidden}
				className="absolute border border-continuous"
				importantForAccessibility={hidden ? "no-hide-descendants" : "auto"}
				pointerEvents={hidden ? "none" : "auto"}
				style={[
					edge,
					{
						borderRadius: call.h / 2,
						height: call.h,
						top: call.top + stage.dy,
					},
					box,
				]}
			>
				<PressScale
					accessibilityLabel={landing ? LANDING_COPY.cta : STORY.seatButton}
					className="flex-1 items-center justify-center"
					onPress={landing ? onNext : onSeat}
				>
					<Animated.View className="absolute inset-x-4" style={comeIn}>
						<AppText {...line} center style={{ color: css(CALL_COLORS.dark) }}>
							{LANDING_COPY.cta}
						</AppText>
					</Animated.View>
					<AnimatedAppText {...line} style={pullUp}>
						{STORY.seatButton}
					</AnimatedAppText>
				</PressScale>
			</Animated.View>
			<Animated.View
				accessibilityElementsHidden={hidden || !landing}
				className="absolute"
				importantForAccessibility={
					hidden || !landing ? "no-hide-descendants" : "auto"
				}
				pointerEvents={hidden || !landing ? "none" : "auto"}
				style={[edge, { height: account.h, top: account.top + stage.dy }, link]}
			>
				<PressScale
					className="flex-1 items-center justify-center"
					onPress={onSeat}
				>
					<AppText
						adjustsFontSizeToFit
						color="nightInk2"
						maxFontSizeMultiplier={account.max}
						minimumFontScale={CONTROL_MIN_SCALE}
						numberOfLines={1}
						variant="callout"
						weight="semibold"
					>
						{LANDING_COPY.haveAccount}
					</AppText>
				</PressScale>
			</Animated.View>
		</>
	);
}
