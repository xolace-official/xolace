import type { LegendListRef } from "@legendapp/list/react-native";
import type { RefObject } from "react";
import Animated, { FadeIn } from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { PLAY_AS_CHOSEN, REDUCED_FADE_MS } from "@/design/springs";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { useThreadScreen } from "./thread-data";
import { useUnseen } from "./use-unseen";

const DOWN = { android: "arrow_downward", ios: "arrow.down" } as const;
const FADE = FadeIn.duration(REDUCED_FADE_MS).reduceMotion(
	PLAY_AS_CHOSEN.reduceMotion
);

/** Over the composer, when theirs came while you read further up. A tap goes down to them. */
export function NewMessages({
	list,
}: {
	list: RefObject<LegendListRef | null>;
}) {
	const { state } = useThreadScreen();
	const unseen = useUnseen(state.arrived, list);
	const reduced = useEffectiveReducedMotion();
	const color = useTokenColor("accent-foreground");
	if (unseen === 0) {
		return null;
	}
	return (
		<Animated.View
			className="items-center"
			entering={FADE}
			pointerEvents="box-none"
		>
			<GlassButton
				accessibilityLabel={COPY.newMessages(unseen)}
				className="h-9 flex-row items-center gap-1.5 px-3.5"
				fill="accent"
				hitSlop={6}
				onPress={() => list.current?.scrollToEnd({ animated: !reduced })}
				testID="new-messages"
			>
				<Icon color={color} name={DOWN} size={13} weight="bold" />
				<AppText color="accentForeground" variant="caption" weight="semibold">
					{COPY.newMessages(unseen)}
				</AppText>
			</GlassButton>
		</Animated.View>
	);
}
