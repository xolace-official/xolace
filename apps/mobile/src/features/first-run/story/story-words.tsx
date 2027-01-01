import { View } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { BEATS, LANDING_COPY } from "../copy";
import { BOARD_TEXT_MAX, BOARD_TITLE_MAX } from "../first-run-layout";
import { BOARD, clamp, ease, type Stage, seg } from "../first-run-motion";
import { css, type RGB } from "../first-run-palette";
import {
	ageB,
	ageOfBeat,
	LANDING,
	OPEN,
	offSeat,
	type SEng,
} from "./story-scene";

/** Where a column of words ends, in board points. Large text grows up from here. */
const LANDING_FOOT = 664;
const CARD_FOOT = 696;
const RISE = { by: 16, ms: 750 } as const;
const OUT_MS = 260;
const FADE_RM = 250;
const CARD_AT = { body: 600, label: 350, title: 450 } as const;

const LABEL_COLORS: readonly RGB[] = [
	[159, 230, 238],
	[255, 178, 125],
	[255, 216, 138],
	[185, 240, 210],
];

/** How far in a line of `beat` is, if it comes `at` ms after the beat does. */
function shown(e: SEng, beat: number, at: number) {
	"worklet";
	const age = e.beat === beat ? ageOfBeat(e) : e.prevAge;
	const arrived = e.rm
		? clamp(age / FADE_RM)
		: ease(seg(age, at, at + RISE.ms));
	if (e.beat === beat) {
		return arrived;
	}
	return e.prev === beat ? arrived * (1 - seg(ageB(e), 0, OUT_MS)) : 0;
}

function useLine(eng: SharedValue<SEng>, beat: number, at: number) {
	return useAnimatedStyle(() => {
		const e = eng.get();
		const inn = shown(e, beat, at);
		const risen = e.rm || e.beat !== beat ? 1 : inn;
		return {
			opacity: inn * offSeat(e),
			transform: [{ translateY: RISE.by * (1 - risen) }],
		};
	});
}

interface CardProps {
	at: { body: number; label?: number; title: number };
	beat: number;
	body: string;
	current: boolean;
	eng: SharedValue<SEng>;
	foot: number;
	label?: string;
	title: string;
}

function Card({ at, beat, body, current, eng, foot, label, title }: CardProps) {
	const labelIn = useLine(eng, beat, at.label ?? 0);
	const titleIn = useLine(eng, beat, at.title);
	const bodyIn = useLine(eng, beat, at.body);
	return (
		<View
			accessibilityElementsHidden={!current}
			className="absolute inset-x-5 items-center"
			importantForAccessibility={current ? "auto" : "no-hide-descendants"}
			pointerEvents="none"
			style={{ bottom: BOARD.h - foot }}
		>
			{label ? (
				<Animated.View className="mb-3" style={labelIn}>
					<AppText
						center
						maxFontSizeMultiplier={BOARD_TEXT_MAX}
						style={{ color: css(LABEL_COLORS[beat]) }}
						variant="callout"
						weight="semibold"
					>
						{label}
					</AppText>
				</Animated.View>
			) : null}
			<Animated.View style={titleIn}>
				<AppText
					accessibilityRole="header"
					center
					color="nightInk"
					maxFontSizeMultiplier={BOARD_TITLE_MAX}
					variant="display"
				>
					{title}
				</AppText>
			</Animated.View>
			<Animated.View className="mt-4 px-3" style={bodyIn}>
				<AppText
					center
					color="nightInk2"
					maxFontSizeMultiplier={BOARD_TEXT_MAX}
					variant="body"
				>
					{body}
				</AppText>
			</Animated.View>
		</View>
	);
}

export function StoryWords({
	beat,
	eng,
	hidden,
	stage,
}: {
	beat: number;
	eng: SharedValue<SEng>;
	hidden: boolean;
	stage: Stage;
}) {
	return (
		<View
			className="absolute"
			pointerEvents="none"
			style={{
				height: BOARD.h,
				left: stage.dx,
				top: stage.dy,
				width: BOARD.w,
			}}
		>
			<Card
				at={OPEN}
				beat={LANDING}
				body={LANDING_COPY.body}
				current={beat === LANDING && !hidden}
				eng={eng}
				foot={LANDING_FOOT}
				title={LANDING_COPY.title}
			/>
			{BEATS.map((b, i) => (
				<Card
					at={CARD_AT}
					beat={i}
					body={b.body}
					current={beat === i && !hidden}
					eng={eng}
					foot={CARD_FOOT}
					key={b.id}
					label={b.label}
					title={b.title}
				/>
			))}
		</View>
	);
}
