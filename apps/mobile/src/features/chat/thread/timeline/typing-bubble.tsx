import { View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { PLAY_AS_CHOSEN, REDUCED_FADE_MS } from "@/design/springs";
import { COPY } from "../../copy";
import { useThreadScreen } from "../thread-data";

const FADE = FadeIn.duration(REDUCED_FADE_MS).reduceMotion(
	PLAY_AS_CHOSEN.reduceMotion
);

/**
 * At the end of the timeline while they type. A screen reader finds it in the header instead,
 * where it is read when asked for and never announced.
 */
export function TypingBubble({ name }: { name: string }) {
	const { state } = useThreadScreen();
	if (!state.typing) {
		return null;
	}
	return (
		<Animated.View
			accessibilityElementsHidden
			className="mt-2 items-start px-gutter"
			entering={FADE}
			importantForAccessibility="no-hide-descendants"
			testID="typing"
		>
			<View
				className="max-w-[78%] rounded-[19px] bg-surface-secondary px-3.5 py-2"
				style={{ borderCurve: "continuous" }}
			>
				<AppText color="muted" numberOfLines={1} variant="callout">
					{COPY.typingBubble(name)}
				</AppText>
			</View>
		</Animated.View>
	);
}
