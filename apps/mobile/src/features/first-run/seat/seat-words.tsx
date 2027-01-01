import { View } from "react-native";
import Animated, {
	type SharedValue,
	useAnimatedStyle,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { SEAT } from "../copy";
import { SEAT_TEXT_MAX, SEAT_TITLE_MAX } from "../first-run-layout";
import { ease, seg } from "../first-run-motion";
import { AUTH, ageAuth, type SEng } from "../story/story-scene";
import { seatAge } from "./seat-in";

const SWAP = {
	at: AUTH.seated + 100,
	from: AUTH.seated - 100,
	to: AUTH.seated + 300,
};

function Words({ eng, after }: { eng: SharedValue<SEng>; after: boolean }) {
	const style = useAnimatedStyle(() => {
		const e = eng.get();
		const aa = ageAuth(e);
		const isAfter = aa >= SWAP.at;
		const dip =
			aa >= 0 ? 1 - Math.sin(Math.PI * seg(aa, SWAP.from, SWAP.to)) : 1;
		const inn = e.rm ? 1 : ease(seg(seatAge(e), 520, 950));
		return {
			opacity: (isAfter === after ? 1 : 0) * inn * dip,
			transform: [{ translateY: e.rm ? 0 : 10 * (1 - inn) }],
		};
	});
	return (
		<Animated.View
			className={cn(
				"items-center gap-2",
				after && "absolute inset-0 justify-center"
			)}
			style={style}
		>
			<AppText
				center
				color="nightInk"
				maxFontSizeMultiplier={SEAT_TITLE_MAX}
				variant="greeting"
			>
				{after ? SEAT.seatedTitle : SEAT.title}
			</AppText>
			<AppText
				center
				color="nightInk2"
				maxFontSizeMultiplier={SEAT_TEXT_MAX}
				variant="subhead"
			>
				{after ? SEAT.seatedSub : SEAT.sub}
			</AppText>
		</Animated.View>
	);
}

export function SeatWords({
	eng,
	seated,
}: {
	eng: SharedValue<SEng>;
	seated: boolean;
}) {
	const title = seated ? SEAT.seatedTitle : SEAT.title;
	const sub = seated ? SEAT.seatedSub : SEAT.sub;
	return (
		<View
			accessibilityLabel={`${title} ${sub}`}
			accessibilityLiveRegion="polite"
			accessibilityRole="header"
			accessible
		>
			<Words after={false} eng={eng} />
			<Words after eng={eng} />
		</View>
	);
}
