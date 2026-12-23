import Animated, { type SharedValue } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { fadeUp } from "@/design/entering";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { useToday } from "../today-data";
import { useTodayFrame } from "../today-frame";
import { useLineSeen } from "./use-line-seen";

const CHEVRON = 11;
const FADE_MS = 240;

/**
 * One quiet line under a free user's kindling (#1337): it opens the paywall.
 * Key it by the kindling, so it's seen afresh on a new one. `bottom` is the
 * card's bottom edge, which it sits on.
 */
export function KindlingPlusLine({ bottom }: { bottom: SharedValue<number> }) {
	const { actions } = useToday();
	const { reduced } = useTodayFrame();
	const muted = useTokenColor("muted");
	useLineSeen(bottom, actions.markPlusLineSeen);

	return (
		<Animated.View entering={fadeUp(0, FADE_MS, 0, reduced)}>
			<PressScale
				accessibilityHint={COPY.kindling.plusLine.hint}
				accessibilityLabel={COPY.kindling.plusLine.text}
				className="mt-1.5 -mb-2 min-h-11 flex-row items-center gap-1.5 py-2"
				onPress={actions.openPlusLine}
			>
				<AppText className="shrink" color="muted" variant="footnote">
					{COPY.kindling.plusLine.text}
				</AppText>
				<Icon
					color={muted}
					name={{ android: "chevron_right", ios: "chevron.right" }}
					size={CHEVRON}
				/>
			</PressScale>
		</Animated.View>
	);
}
