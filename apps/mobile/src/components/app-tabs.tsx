import { isLiquidGlassAvailable } from "expo-glass-effect";
import {
	NativeTabs,
	type NativeTabsTriggerIconProps,
} from "expo-router/native-tabs";
import { useThemeColor } from "heroui-native";
import { View } from "react-native";
import { TABS } from "@/features/navigation/tabs";
import { useMakeTabIcon } from "@/features/pieces/notice/use-make-tab-icon";
import { usePiecesDot } from "@/features/pieces/notice/use-notice";
import { MiniPlayerAccessory } from "@/features/player/now-playing/mini-player-accessory";
import { MiniPlayerOverlay } from "@/features/player/now-playing/mini-player-overlay";
import { useYouTabIcon } from "@/features/you/avatar/use-you-tab-icon";
import { playSoftPress } from "@/lib/haptics";
import { useMiniPlayerShown } from "@/lib/now-playing/now-playing-store";
import { useUnreadBadge } from "@/lib/stream-chat/use-unread-badge";

const SCREEN_LISTENERS = {
	tabPress: () => {
		playSoftPress();
	},
};

/**
 * A drawn image over a tab's own icon (You's avatar, Make's plus with its
 * dot). Android keeps the Material glyph: there `md` wins over `src`. No
 * `sf`, since on iOS `sf` would win over the image.
 */
function withImage(
	icon: NativeTabsTriggerIconProps,
	image: NativeTabsTriggerIconProps | null
): NativeTabsTriggerIconProps {
	if (!image) {
		return icon;
	}
	return "md" in icon && icon.md ? { ...image, md: icon.md } : image;
}

export default function AppTabs() {
	const accent = useThemeColor("accent");
	const background = useThemeColor("background");
	const unread = useUnreadBadge();
	const unreadLabel = unread ? String(unread) : undefined;
	const piecesDot = usePiecesDot();
	const showPlayer = useMiniPlayerShown();
	const avatarIcon = useYouTabIcon();
	const glass = isLiquidGlassAvailable();
	// On iOS 26 Make is a glass button that clips the system badge, so the
	// dot is drawn inside its icon there instead.
	const makeIcon = useMakeTabIcon(glass && piecesDot);

	return (
		<View className="flex-1">
			<NativeTabs
				backgroundColor={glass ? undefined : background}
				disableTransparentOnScrollEdge={!glass}
				minimizeBehavior="onScrollDown"
				screenListeners={SCREEN_LISTENERS}
				tintColor={accent}
			>
				{showPlayer && glass ? (
					<NativeTabs.BottomAccessory>
						<MiniPlayerAccessory />
					</NativeTabs.BottomAccessory>
				) : null}
				{TABS.map((tab) => (
					<NativeTabs.Trigger
						disableAutomaticContentInsets={tab.ownInsets}
						key={tab.name}
						name={tab.name}
						role={tab.role}
						testID={`tab-${tab.name}`}
					>
						<NativeTabs.Trigger.Icon
							{...withImage(
								tab.icon,
								(tab.avatar && avatarIcon) ||
									(tab.badge === "pieces" && makeIcon) ||
									null
							)}
						/>
						<NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
						{tab.badge === "unread" && (
							// No children at zero: `hidden` alone still painted a "0".
							<NativeTabs.Trigger.Badge hidden={!unread}>
								{unreadLabel}
							</NativeTabs.Trigger.Badge>
						)}
						{tab.badge === "pieces" && (
							// No children: a dot, not a count. Not on iOS 26's glass button,
							// which cuts it off: `makeIcon` carries the dot there.
							<NativeTabs.Trigger.Badge hidden={!piecesDot || glass} />
						)}
					</NativeTabs.Trigger>
				))}
			</NativeTabs>
			{showPlayer && !glass && <MiniPlayerOverlay />}
		</View>
	);
}
