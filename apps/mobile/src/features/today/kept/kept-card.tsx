import { View } from "react-native";
import Animated, {
	FadeIn,
	FadeOut,
	ReduceMotion,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { AskedQuestion } from "@/components/shared/asked-question";
import { Card } from "@/components/shared/card";
import { GlassButton } from "@/components/shared/glass-button";
import { PressScale } from "@/components/shared/press-scale";
import { REDUCED_FADE_MS } from "@/design/springs";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { COPY } from "../copy";
import { useToday } from "../today-data";

const FADE_MS = 320;

/** The question they kept, until they answer it, let it go or it lapses. */
export function KeptCard() {
	const { actions, state } = useToday();
	const fadeMs = useEffectiveReducedMotion() ? REDUCED_FADE_MS : FADE_MS;
	if (!state.kept) {
		return null;
	}
	return (
		<Animated.View
			entering={FadeIn.duration(fadeMs).reduceMotion(ReduceMotion.Never)}
			exiting={FadeOut.duration(fadeMs).reduceMotion(ReduceMotion.Never)}
			testID="kept-question"
		>
			<Card className="gap-3 px-5 pt-5 pb-3">
				<AppText color="muted" variant="footnote" weight="semibold">
					{COPY.kept.label}
				</AppText>
				<AskedQuestion>{state.kept.text}</AskedQuestion>
				<View className="flex-row items-center gap-5">
					<GlassButton
						accessibilityHint={COPY.opensReflect}
						className="min-h-11 items-center justify-center px-5"
						onPress={actions.answerKept}
						testID="kept-question-answer"
					>
						<AppText color="background" variant="callout" weight="semibold">
							{COPY.kept.answer}
						</AppText>
					</GlassButton>
					<PressScale
						className="min-h-11 justify-center"
						hitSlop={8}
						onPress={actions.letGoKept}
						testID="kept-question-let-go"
					>
						<AppText color="muted" variant="callout">
							{COPY.kept.letGo}
						</AppText>
					</PressScale>
				</View>
				{state.kept.reminder ? (
					<View className="flex-row flex-wrap items-center justify-between gap-x-3 gap-y-2 border-separator border-t pt-3">
						<AppText variant="callout">{COPY.kept.reminder}</AppText>
						<GlassButton
							className="min-h-11 items-center justify-center px-5 py-2"
							fill="secondary"
							onPress={actions.turnOffReminder}
							testID="kept-question-reminder-off"
						>
							<AppText variant="callout" weight="semibold">
								{COPY.kept.reminderOff}
							</AppText>
						</GlassButton>
					</View>
				) : null}
			</Card>
		</Animated.View>
	);
}
