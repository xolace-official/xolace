import { type ReactNode, useEffect, useState } from "react";
import { Presets } from "react-native-pulsar";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
	withTiming,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import { fadeUp } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import {
	playAffirmativePress,
	playCompassionateHold,
	playSoftPress,
} from "@/lib/haptics";
import { COPY } from "../copy";
import { ACTIONS } from "../motion";
import { useReflect } from "../reflect-data";
import { useReflectDraw } from "../reflect-draw";

const HIDE = { drop: 16, ms: 300 } as const;
const STEP = { button: 2, hint: 1, row: 3 } as const;

function hintFor(pickMode: boolean, atCap: boolean, outOfTalkTime: boolean) {
	if (pickMode) {
		return COPY.mirror.pickHint;
	}
	if (atCap) {
		return COPY.mirror.capHint;
	}
	return outOfTalkTime ? COPY.mirror.outOfTalkTime : COPY.mirror.hint;
}

/**
 * Fades its children up after a wait, and takes no touch until then: Android gives
 * taps to a view at opacity 0, so a button still waiting could be pressed unseen.
 */
function Entrance({
	afterMs,
	children,
	className,
	reduced,
}: {
	afterMs: number;
	children: ReactNode;
	className?: string;
	reduced: boolean;
}) {
	// The fade reads its delay once, on mount, so the touches do too.
	const [delay] = useState(reduced ? 0 : afterMs);
	const [showing, setShowing] = useState(false);
	// biome-ignore lint/plugin/no-unreasoned-effect: a timer that lets touches in when the fade (a Reanimated entering animation) starts.
	useEffect(() => {
		const id = setTimeout(() => setShowing(true), delay);
		return () => clearTimeout(id);
	}, [delay]);
	return (
		<Animated.View
			className={className}
			entering={fadeUp(delay, ACTIONS.ms, ACTIONS.rise, reduced, ACTIONS.ease)}
			pointerEvents={showing ? "auto" : "none"}
		>
			{children}
		</Animated.View>
	);
}

export function MirrorActions({ startMs }: { startMs: number }) {
	const { state, actions } = useReflect();
	const { reduced } = useReflectDraw();
	const {
		nq,
		sayMore,
		pickMode,
		atCap,
		canSayMore,
		sayMoreHelps,
		landN,
		outOfTalkTime,
	} = state;
	// biome-ignore lint/plugin/no-unreasoned-effect: plays the compassionate-hold haptic when the rewrites run out.
	useEffect(() => {
		if (atCap) {
			playCompassionateHold();
		}
	}, [atCap]);
	const hidden = nq || sayMore;
	const away = useSharedValue(hidden ? 1 : 0);
	// biome-ignore lint/plugin/no-unreasoned-effect: hides or shows the actions (a Reanimated shared value).
	useEffect(() => {
		away.set(
			withTiming(hidden ? 1 : 0, { duration: HIDE.ms, ...PLAY_AS_CHOSEN })
		);
	}, [hidden, away]);
	const style = useAnimatedStyle(() => ({
		opacity: 1 - away.get(),
		transform: [{ translateY: reduced ? 0 : HIDE.drop * away.get() }],
	}));
	const at = (step: number) => startMs + ACTIONS.stepMs * step;

	return (
		<Animated.View
			className="gap-2.5"
			key={landN}
			pointerEvents={hidden ? "none" : "box-none"}
			style={style}
		>
			<Entrance afterMs={at(STEP.hint)} reduced={reduced}>
				<AppText
					accessibilityLiveRegion="polite"
					center
					className="mb-0.5 text-[12.5px]"
					color="subtle"
					variant="caption"
				>
					{hintFor(pickMode, atCap, outOfTalkTime)}
				</AppText>
			</Entrance>
			<Entrance afterMs={at(STEP.button)} reduced={reduced}>
				<GlassButton
					accessibilityRole="button"
					className="h-14 items-center justify-center rounded-full"
					onPress={() => {
						playAffirmativePress();
						actions.thatsIt();
					}}
				>
					<AppText
						className="text-[17px]"
						color="background"
						variant="body"
						weight="semibold"
					>
						{COPY.mirror.thatsIt}
					</AppText>
				</GlassButton>
			</Entrance>
			<Entrance
				afterMs={at(STEP.row)}
				className="flex-row items-center gap-2.5"
				reduced={reduced}
			>
				{atCap ? (
					<PressScale
						accessibilityRole="button"
						className="h-12.5 flex-1 items-center justify-center"
						onPress={actions.leaveIt}
					>
						<AppText
							className="text-[15px]"
							color="muted"
							variant="callout"
							weight="medium"
						>
							{COPY.mirror.leaveIt}
						</AppText>
					</PressScale>
				) : (
					<>
						{outOfTalkTime ? (
							<PressScale
								accessibilityRole="button"
								className="h-12.5 flex-1 items-center justify-center rounded-full bg-surface-secondary"
								onPress={actions.moreTalkTime}
							>
								<AppText
									className="text-[15.5px]"
									variant="callout"
									weight="semibold"
								>
									{COPY.mirror.moreTalkTime}
								</AppText>
							</PressScale>
						) : null}
						{canSayMore ? (
							<PressScale
								accessibilityHint={
									sayMoreHelps ? COPY.mirror.sayMoreHelps : undefined
								}
								accessibilityRole="button"
								className="h-12.5 flex-1 items-center justify-center rounded-full bg-surface-secondary"
								onPress={() => {
									playSoftPress();
									actions.sayMore();
								}}
							>
								<AppText
									className="text-[15.5px]"
									variant="callout"
									weight="semibold"
								>
									{COPY.mirror.sayMore}
								</AppText>
							</PressScale>
						) : null}
						<PressScale
							accessibilityRole="button"
							className="h-12.5 flex-1 items-center justify-center"
							haptic={Presets.System.selection}
							onPress={() => actions.notQuite()}
						>
							<AppText
								className="text-[15px]"
								color="accentInk"
								variant="callout"
								weight="semibold"
							>
								{COPY.mirror.notQuite}
							</AppText>
						</PressScale>
					</>
				)}
			</Entrance>
		</Animated.View>
	);
}
