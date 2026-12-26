import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { shortFade } from "@/design/entering";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";

const DOWN = { android: "keyboard_arrow_down", ios: "chevron.down" } as const;
const FADE = shortFade();
const GAP = 10;
/** On Android the screen ends at the tab bar. On iOS it goes behind it, and the inset covers it. */
const ENDS_AT_TABS = process.env.EXPO_OS === "android";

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
	const insets = useSafeAreaInsets();
	const inset = aboveTabs && ENDS_AT_TABS ? 0 : insets.bottom;
	const player = useMiniPlayerInset();
	const color = useTokenColor("accent-foreground");
	if (count === 0) {
		return null;
	}
	return (
		<Animated.View
			className="absolute self-center"
			entering={FADE}
			style={{ bottom: inset + player + GAP }}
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
