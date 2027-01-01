import { View } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { BEATS } from "../copy";
import { clamp, ease, type Stage, seg } from "../first-run-motion";
import { ageB, DUR, LANDING, offSeat, type SEng } from "./story-scene";

const BARS = { h: 3, side: 20, top: 56 } as const;
/** How long the landing's controls take to become the cards'. */
export const CHANGE_MS = 500;

/** 0 on the landing, 1 on the cards. */
export function onCards(e: SEng) {
	"worklet";
	if (e.beat === LANDING) {
		return 0;
	}
	return e.rm || e.prev !== LANDING ? 1 : ease(seg(ageB(e), 0, CHANGE_MS));
}

function Bar({ eng, i }: { eng: SharedValue<SEng>; i: number }) {
	const fill = useAnimatedStyle(() => {
		const e = eng.get();
		let progress = i < e.beat ? 1 : 0;
		if (i === e.beat) {
			progress = e.rm || e.sr ? 1 : clamp(e.bar / DUR[i]);
		}
		return { transform: [{ scaleX: progress }] };
	});
	return (
		<View
			className="flex-1 overflow-hidden rounded-[2px] bg-white/25"
			style={{ height: BARS.h }}
		>
			<Animated.View
				className="w-full bg-white"
				style={[{ height: BARS.h, transformOrigin: "left" }, fill]}
			/>
		</View>
	);
}

export function StoryBars({
	eng,
	stage,
}: {
	eng: SharedValue<SEng>;
	stage: Stage;
}) {
	const style = useAnimatedStyle(() => {
		const e = eng.get();
		return { opacity: offSeat(e) * onCards(e) };
	});
	return (
		<Animated.View
			accessible={false}
			className="absolute flex-row gap-1"
			pointerEvents="none"
			style={[
				{
					left: BARS.side + stage.inset,
					right: BARS.side + stage.inset,
					top: BARS.top + stage.dy,
				},
				style,
			]}
		>
			{BEATS.map((b, i) => (
				<Bar eng={eng} i={i} key={b.id} />
			))}
		</Animated.View>
	);
}
