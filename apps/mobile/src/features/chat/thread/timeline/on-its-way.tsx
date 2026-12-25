import Animated, { FadeIn } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../../copy";

const CLOCK = { android: "schedule", ios: "clock" } as const;
/** Most messages are through before this, and never show it. */
const LATE = FadeIn.delay(300)
	.duration(150)
	.reduceMotion(PLAY_AS_CHOSEN.reduceMotion);

/** Beside your bubble, so the list doesn't move as it comes and goes. The message speaks it. */
export function Clock() {
	const muted = useTokenColor("muted");
	return (
		<Animated.View
			className="absolute bottom-3 -left-5"
			entering={LATE}
			testID="on-its-way"
		>
			<Icon color={muted} name={CLOCK} size={13} />
		</Animated.View>
	);
}

/** Under the last of the messages waiting for a connection. */
export function Waiting() {
	return (
		<AppText
			accessibilityElementsHidden
			className="mt-1 text-[12px]"
			color="muted"
			importantForAccessibility="no"
			variant="caption"
		>
			{COPY.onItsWay.waiting}
		</AppText>
	);
}
