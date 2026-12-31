import { useEffect, useEffectEvent, useState } from "react";
import { View } from "react-native";
import Animated, {
	FadeIn,
	FadeOut,
	ReduceMotion,
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { AskedQuestion } from "@/components/shared/asked-question";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import { REDUCED_FADE_MS } from "@/design/springs";
import { playSoftPress } from "@/lib/haptics";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { useSessionEnd } from "../session-end-data";
import { LAYOUT, T2 } from "../session-look";
import { cardRise } from "../timeline";
import { KeepReminder } from "./keep-reminder";

const C = LAYOUT.card;
const N = LAYOUT.next;
const K = COPY.keep;
const FADE_MS = 320;
const LABEL_MAX = 1.4;
const BUTTON = "flex-1 items-center justify-center rounded-full";

/** One question to keep for next time. Nothing is kept unless they say so. */
export function KeepCard({
	c2,
	reduced,
}: {
	c2: SharedValue<number>;
	reduced: boolean;
}) {
	const { actions, state } = useSessionEnd();
	const line = useTokenColor("separator");
	const fadeMs = reduced ? REDUCED_FADE_MS : FADE_MS;
	const [passed, setPassed] = useState(false);
	const { question } = state;
	const offered = question !== null;
	const shown = useEffectEvent(actions.questionShown);
	// biome-ignore lint/plugin/no-unreasoned-effect: counts the offer on the server (Convex) once it is on screen.
	useEffect(() => {
		if (offered) {
			shown();
		}
	}, [offered]);
	const rise = useAnimatedStyle(() =>
		cardRise(c2.get(), T2.next.at, T2.next.ms, T2.next.rise, 0.4, reduced)
	);
	if (!question || passed) {
		return null;
	}
	return (
		<Animated.View
			entering={FadeIn.duration(fadeMs).reduceMotion(ReduceMotion.Never)}
			exiting={FadeOut.duration(fadeMs).reduceMotion(ReduceMotion.Never)}
			testID="keep-question"
		>
			<Animated.View
				className="gap-3 border-continuous bg-surface p-4"
				style={[
					{
						borderRadius: N.radius,
						boxShadow: `0 0 0 1px ${line}`,
						marginTop: N.labelTop,
					},
					rise,
				]}
			>
				<AppText color="muted" variant="footnote" weight="semibold">
					{K.label}
				</AppText>
				<AskedQuestion>{question.text}</AskedQuestion>
				{question.replaces ? (
					<AppText color="muted" variant="footnote">
						{K.replaces}
					</AppText>
				) : null}
				{question.kept ? (
					<View>
						<View className="justify-center" style={{ minHeight: C.row }}>
							<AppText
								accessibilityLiveRegion="polite"
								color="muted"
								variant="callout"
								weight="medium"
							>
								{K.kept}
							</AppText>
						</View>
						<KeepReminder />
					</View>
				) : (
					<View className="flex-row" style={{ gap: C.gap }}>
						<GlassButton
							className={BUTTON}
							haptic={playSoftPress}
							onPress={actions.keepQuestion}
							style={{ minHeight: C.row }}
							testID="keep-question-keep"
						>
							<AppText
								color="background"
								maxFontSizeMultiplier={LABEL_MAX}
								variant="callout"
								weight="semibold"
							>
								{K.keep}
							</AppText>
						</GlassButton>
						<PressScale
							className={`${BUTTON} bg-surface-secondary`}
							onPress={() => setPassed(true)}
							style={{ minHeight: C.row }}
						>
							<AppText
								maxFontSizeMultiplier={LABEL_MAX}
								variant="callout"
								weight="semibold"
							>
								{K.notNow}
							</AppText>
						</PressScale>
					</View>
				)}
			</Animated.View>
		</Animated.View>
	);
}
