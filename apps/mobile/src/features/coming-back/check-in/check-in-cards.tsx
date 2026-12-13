import { Pressable, View } from "react-native";
import { Presets } from "react-native-pulsar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useScheme } from "@/design/scheme";
import { cn } from "@/lib/cn";
import { useTokenColors } from "@/lib/use-token-color";
import { useCheckIn } from "../check-in-data";
import type { CheckInAnswer } from "../coming-back-model";
import { CHECK_IN } from "../copy";
import { ANSWER_LOOK } from "./answer-look";
import { Layer, OVERLAP, TOP_ROUND, VENT_H } from "./card-layer";

const CARD_PAD_BOTTOM = 16 + OVERLAP;
const RES_H = 46;
const RES_PAD = 12;
const INSET_TUCK = 24;
const GLYPH = { chevron: 13, icon: 22, mic: 16 } as const;
const LABEL = { fontSize: 22, letterSpacing: -0.22, lineHeight: 26 } as const;
const VENT = { fontSize: 15 } as const;
const RES = { fontSize: 14 } as const;
const CARD_SHADOW = {
	shadowOffset: { height: -6, width: 0 },
	shadowOpacity: 0.25,
	shadowRadius: 8,
} as const;

function AnswerCard({
	answer,
	onPick,
}: {
	answer: CheckInAnswer;
	onPick: () => void;
}) {
	const dark = useScheme() === "dark";
	const look = ANSWER_LOOK[answer.response];
	const [bg, ink, shadow] = useTokenColors([
		dark ? look.dusk : look.bg,
		look.ink,
		"check-in-shadow",
	]);
	return (
		<PressScale
			accessibilityLabel={answer.label}
			card
			className={cn("flex-row items-center gap-3.5 px-5 pt-5", TOP_ROUND)}
			haptic={Presets.System.selection}
			onPress={onPick}
			style={{
				backgroundColor: bg,
				paddingBottom: CARD_PAD_BOTTOM,
				shadowColor: shadow,
				...CARD_SHADOW,
			}}
			testID={`check-in-answer-${answer.answer}`}
		>
			<View
				className={cn(
					"size-13 items-center justify-center rounded-full",
					dark ? "bg-white/8" : "bg-white/75"
				)}
			>
				<Icon color={ink ?? ""} name={look.icon} size={GLYPH.icon} />
			</View>
			<AppText className="flex-1" style={LABEL} variant="headlineL">
				{answer.label}
			</AppText>
			<View className="size-10 items-center justify-center rounded-full bg-foreground/8">
				<Icon
					color={ink ?? ""}
					name={{ android: "chevron_right", ios: "chevron.right" }}
					size={GLYPH.chevron}
					weight="semibold"
				/>
			</View>
		</PressScale>
	);
}

/** `onPicked` runs when a tap picks the first answer (later taps change nothing). */
export function CheckInCards({ onPicked }: { onPicked: () => void }) {
	const { state, actions } = useCheckIn();
	const { answers, chosen, picked, careful, reduced } = state;
	const [muted] = useTokenColors(["muted"]);
	const insets = useSafeAreaInsets();
	const any = picked !== null;
	const bottom = Math.max(0, insets.bottom - INSET_TUCK);

	return (
		<View style={{ paddingTop: OVERLAP }}>
			{answers.map((a, j) => (
				<Layer
					chosen={chosen?.answer === a.answer}
					j={j}
					key={a.answer}
					picked={any}
					reduced={reduced}
				>
					<AnswerCard
						answer={a}
						onPick={() => {
							actions.pick(a);
							if (!any) {
								onPicked();
							}
						}}
					/>
				</Layer>
			))}
			<Layer
				chosen={picked === "vent"}
				j={answers.length}
				picked={any}
				reduced={reduced}
			>
				<Pressable
					accessibilityLabel={CHECK_IN.vent.a11y}
					accessibilityRole="button"
					className={cn(
						"flex-row items-center justify-center gap-2.5 bg-surface px-5 pt-1",
						TOP_ROUND
					)}
					onPress={() => {
						Presets.flick();
						actions.vent();
					}}
					style={{
						minHeight: VENT_H + (careful ? 0 : bottom),
						paddingBottom: careful ? 0 : bottom,
					}}
					testID="check-in-vent"
				>
					<Icon
						color={muted ?? ""}
						name={{ android: "mic", ios: "mic" }}
						size={GLYPH.mic}
					/>
					<AppText
						center
						className="shrink"
						color="muted"
						style={VENT}
						variant="callout"
						weight="medium"
					>
						<AppText style={VENT} variant="callout" weight="semibold">
							{CHECK_IN.vent.label}
						</AppText>
						{`  ${CHECK_IN.vent.sub}`}
					</AppText>
				</Pressable>
			</Layer>
			{careful ? (
				<Layer
					chosen={false}
					j={answers.length + 1}
					picked={any}
					reduced={reduced}
				>
					<Pressable
						accessibilityRole="link"
						className="items-center justify-center bg-surface"
						onPress={actions.resources}
						style={{
							marginTop: OVERLAP,
							minHeight: RES_H + bottom,
							paddingBottom: RES_PAD + bottom,
						}}
						testID="check-in-resources"
					>
						<AppText
							className="underline"
							color="dangerInk"
							style={RES}
							variant="callout"
							weight="semibold"
						>
							{CHECK_IN.resources}
						</AppText>
					</Pressable>
				</Layer>
			) : null}
		</View>
	);
}
