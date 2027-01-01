import Animated from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { shortFade } from "@/design/entering";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { useThreadScreen } from "./thread-data";
import { toEnd } from "./timeline/to-end";
import { useScrolledUp } from "./use-at-newest";

const DOWN = { android: "arrow_downward", ios: "arrow.down" } as const;
const FADE = shortFade();

/**
 * Over the composer, once you read further up: a tap goes down to the newest message. It counts
 * theirs that came meanwhile, and is only an arrow with none. It stays while the timeline shows
 * an older part of the chat, which scrolling is a long way out of.
 */
export function NewMessages() {
	const {
		actions: { toNewest },
		state: { list, part, unseen },
	} = useThreadScreen();
	const reduced = useEffectiveReducedMotion();
	const color = useTokenColor("accent-foreground");
	const scrolledUp = useScrolledUp(list);
	if (!(scrolledUp || unseen || part.away)) {
		return null;
	}
	return (
		<Animated.View
			className="items-center"
			entering={FADE}
			pointerEvents="box-none"
		>
			<GlassButton
				accessibilityLabel={unseen ? COPY.newMessages(unseen) : COPY.toNewest}
				className="h-9 min-w-9 flex-row items-center justify-center gap-1.5 px-3"
				fill="accent"
				hitSlop={6}
				onPress={() => (part.away ? toNewest() : toEnd(list, reduced))}
				testID="new-messages"
			>
				<Icon color={color} name={DOWN} size={13} weight="bold" />
				{unseen ? (
					<AppText color="accentForeground" variant="caption" weight="semibold">
						{COPY.newMessages(unseen)}
					</AppText>
				) : null}
			</GlassButton>
		</Animated.View>
	);
}
