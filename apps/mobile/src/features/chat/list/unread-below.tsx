import Animated from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { shortFade } from "@/design/entering";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { useFloatInset } from "./use-float-inset";

const DOWN = { android: "keyboard_arrow_down", ios: "chevron.down" } as const;
const FADE = shortFade();
const GAP = 10;

/** How many unread chats are further down than the screen shows. A tap goes to the first. */
export function UnreadBelow({
	aboveTabs,
	count,
	onPress,
}: {
	/** The saved chats have no tab bar. */
	aboveTabs: boolean;
	count: number;
	onPress: () => void;
}) {
	const bottom = useFloatInset(aboveTabs);
	const color = useTokenColor("accent-foreground");
	if (count === 0) {
		return null;
	}
	return (
		<Animated.View
			className="absolute self-center"
			entering={FADE}
			style={{ bottom: bottom + GAP }}
		>
			<GlassButton
				accessibilityLabel={COPY.list.unreadBelowSpoken(count)}
				className="min-h-9 flex-row items-center gap-1.5 px-3.5 py-1"
				fill="accent"
				hitSlop={6}
				onPress={onPress}
				testID="unread-below"
			>
				<AppText color="accentForeground" variant="detail" weight="semibold">
					{COPY.list.unreadBelow(count)}
				</AppText>
				<Icon color={color} name={DOWN} size={12} weight="bold" />
			</GlassButton>
		</Animated.View>
	);
}
