import { useIsFocused } from "expo-router";
import { useEffect, useEffectEvent } from "react";
import Animated, { type SharedValue } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { fadeUp } from "@/design/entering";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { useToday } from "../today-data";
import { useAboveFold, useTodayFrame } from "../today-frame";

const CHEVRON = 11;
const FADE_MS = 240;

/**
 * One quiet line under a free user's kindling (#1337): it opens the paywall.
 * Key it by the kindling, so it's seen afresh on a new one. `bottom` is the
 * card's bottom edge, which it sits on.
 */
export function KindlingPlusLine({ bottom }: { bottom: SharedValue<number> }) {
	const { actions } = useToday();
	const { reduced, waiting } = useTodayFrame();
	const muted = useTokenColor("muted");
	const inView = useAboveFold(bottom);
	const seen = useIsFocused() && inView && !waiting;
	const tell = useEffectEvent(actions.plusLineShown);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the data hook the line was seen on this kindling (PostHog, the device).
	useEffect(() => {
		if (seen) {
			tell();
		}
	}, [seen]);

	return (
		<Animated.View entering={fadeUp(0, FADE_MS, 0, reduced)}>
			<PressScale
				accessibilityHint={COPY.kindling.plusLine.hint}
				accessibilityLabel={COPY.kindling.plusLine.text}
				className="mt-1.5 -mb-2 min-h-11 flex-row items-center gap-1.5"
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
