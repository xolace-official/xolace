// PROTOTYPE (throwaway, #1275). Two small overlays D and E share. The unread-below pill: a glass
// capsule that says how many unread chats are under the fold and scrolls to the first. And E's
// status line: the large title stays "Connect" and "Connecting…" sits under it with a spinner
// (Rocket.Chat's subtitle, Mattermost's spinner); iOS's header has no subtitle here.
import { ActivityIndicator, View } from "react-native";
import Animated, { FadeIn, FadeOut } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";

export function UnreadBelow({
	count,
	onPress,
}: {
	count: number;
	onPress: () => void;
}) {
	const insets = useSafeAreaInsets();
	const ink = useTokenColor("accent-foreground");
	if (count === 0) {
		return null;
	}
	return (
		<Animated.View
			className="absolute self-center"
			entering={FadeIn.duration(180)}
			exiting={FadeOut.duration(140)}
			pointerEvents="box-none"
			style={{ bottom: insets.bottom + 132 }}
		>
			<GlassButton
				accessibilityLabel={`${count} unread below. Scroll to them`}
				className="h-9 flex-row items-center gap-1.5 px-3.5"
				fill="accent"
				onPress={onPress}
			>
				<AppText color="accentForeground" variant="detail" weight="semibold">
					{count} unread
				</AppText>
				<Icon color={ink} name="chevron.down" size={12} weight="semibold" />
			</GlassButton>
		</Animated.View>
	);
}

export function ConnectingLine() {
	const muted = useTokenColor("muted");
	return (
		<View
			accessibilityLiveRegion="polite"
			className="flex-row items-center gap-2 px-4 pb-2"
		>
			<ActivityIndicator color={muted} size="small" />
			<AppText color="muted" variant="detail">
				Connecting…
			</AppText>
		</View>
	);
}
