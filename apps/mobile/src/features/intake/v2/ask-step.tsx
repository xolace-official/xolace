import { ScrollView, View } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { fadeUp, riseIn } from "@/design/entering";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import type { Spot } from "@/features/intake/v2/cards/layout";
import { INTAKE_COPY } from "@/features/intake/v2/copy";
import { useIntake } from "@/features/intake/v2/intake-data";
import type { Opening } from "@/features/intake/v2/use-opening";
import { playSoftPress } from "@/lib/haptics";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";

const COPY = INTAKE_COPY.ask;
const MIC = { android: "mic", ios: "mic.fill" } as const;
const MIC_SIZE = 22;
const BUBBLE_GAP = 20;
const MIN_FOOT = 12;
const STAGGER_MS = 70;
const BUBBLE_MS = 260;

interface Props {
	flux: Spot;
	opening: Opening;
}

/** Flux asks, and answers back when a quick reply is tapped. */
export function AskStep({ flux, opening }: Props) {
	const insets = useSafeAreaInsets();
	const reduced = useEffectiveReducedMotion();
	const { line, reply, typed } = opening;

	return (
		<ScrollView
			alwaysBounceVertical={false}
			className="flex-1"
			contentContainerClassName="grow px-5"
			contentContainerStyle={{
				paddingBottom: Math.max(insets.bottom, MIN_FOOT),
				paddingTop: flux.top + flux.size + BUBBLE_GAP,
			}}
		>
			<Animated.View
				className="rounded-[28px] border border-border border-continuous bg-surface px-[22px] pt-[18px] pb-5"
				layout={
					reduced
						? undefined
						: LinearTransition.duration(BUBBLE_MS).reduceMotion(
								PLAY_AS_CHOSEN.reduceMotion
							)
				}
			>
				<View className="absolute -top-2 left-1/2 ml-3.5 size-4 rotate-45 border-border border-t border-l bg-surface" />
				<AppText color={reply ? "emberInk" : "muted"} variant="callout">
					{reply ? `“${reply.text}”` : COPY.hello}
				</AppText>
				{/* The whole line, unseen, holds the bubble's size while it is typed. */}
				<View className="mt-1">
					<AppText className="opacity-0" variant="headlineL">
						{line}
					</AppText>
					<AppText
						accessibilityLabel={line}
						accessibilityLiveRegion="polite"
						accessibilityRole="header"
						className="absolute inset-0"
						variant="headlineL"
					>
						{typed.text}
					</AppText>
				</View>
			</Animated.View>

			{typed.done && !reply ? (
				<View className="mt-[22px] items-end gap-2.5">
					{COPY.replies.map((quick, i) => (
						<Animated.View
							entering={riseIn(i * STAGGER_MS, reduced)}
							key={quick.text}
						>
							<PressScale
								className="min-h-[50px] justify-center rounded-[25px] rounded-br-lg border border-accent/30 border-continuous bg-accent/15 px-5 py-2"
								haptic={playSoftPress}
								onPress={() => opening.setReply(quick)}
							>
								<AppText variant="subhead" weight="medium">
									{quick.text}
								</AppText>
							</PressScale>
						</Animated.View>
					))}
				</View>
			) : null}

			<View className="min-h-4 flex-1" />
			{typed.done && reply ? <Confirm opening={opening} /> : null}
			{typed.done && !reply ? <AnswerBox /> : null}
		</ScrollView>
	);
}

function Confirm({ opening }: { opening: Opening }) {
	const { actions } = useIntake();
	const reduced = useEffectiveReducedMotion();
	const { reply } = opening;
	if (!reply) {
		return null;
	}
	return (
		<Animated.View className="gap-1 pb-2" entering={riseIn(0, reduced)}>
			<PressScale
				card
				className="min-h-14 items-center justify-center rounded-full bg-accent px-5 py-2"
				haptic={playSoftPress}
				onPress={() => actions.reply(reply.text)}
			>
				<AppText
					className="text-accent-foreground"
					variant="body"
					weight="semibold"
				>
					{COPY.startThere}
				</AppText>
			</PressScale>
			<PressScale
				className="h-12 items-center justify-center"
				onPress={() => opening.setReply(null)}
			>
				<AppText color="muted" variant="callout" weight="medium">
					{COPY.notQuite}
				</AppText>
			</PressScale>
		</Animated.View>
	);
}

const BOX_DELAY_MS = 220;
const BOX_MS = 360;
const BOX_RISE = 12;

function AnswerBox() {
	const { actions } = useIntake();
	const reduced = useEffectiveReducedMotion();
	const onAccent = useTokenColor("accent-foreground");
	return (
		<Animated.View
			className="gap-1"
			entering={fadeUp(BOX_DELAY_MS, BOX_MS, BOX_RISE, reduced)}
		>
			<View className="flex-row items-center gap-1.5 rounded-full border border-border bg-surface-secondary p-1.5">
				<PressScale
					card
					className="min-h-12 flex-1 justify-center px-3.5"
					onPress={actions.type}
					testID="intake-type"
				>
					<AppText color="muted" variant="subhead">
						{COPY.placeholder}
					</AppText>
				</PressScale>
				<PressScale
					accessibilityLabel={COPY.micLabel}
					className="size-12 items-center justify-center rounded-full bg-accent"
					haptic={playSoftPress}
					onPress={actions.talk}
				>
					<Icon color={onAccent} name={MIC} size={MIC_SIZE} />
				</PressScale>
			</View>
			<View className="flex-row items-center justify-between gap-3 pl-1">
				<AppText className="flex-1" color="muted" variant="caption">
					{COPY.privacy}
				</AppText>
				<PressScale
					className="h-11 justify-center px-2"
					onPress={actions.skip}
					testID="intake-skip"
				>
					<AppText variant="callout" weight="medium">
						{INTAKE_COPY.skip}
					</AppText>
				</PressScale>
			</View>
		</Animated.View>
	);
}
