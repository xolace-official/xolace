import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { GlassButton } from "@/components/shared/glass-button";
import { Icon, type IconName } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { useMiniPlayerInset } from "@/lib/now-playing/now-playing-store";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";

const ICONS = {
	earlier: { android: "history", ios: "clock.arrow.circlepath" },
	encryption: { android: "shield_lock", ios: "lock.shield" },
	new: { android: "auto_awesome", ios: "sparkles" },
	policy: { android: "description", ios: "doc.text" },
} as const;
const TOP = 36;
const BOTTOM = 12;
/** On Android a tab's screen ends at the tab bar. On iOS it goes behind it. */
const ENDS_AT_TABS = process.env.EXPO_OS === "android";

/** What changed with Chat v1, shaped like Apple's "What's New" (plan §8.6). */
export function Intro({
	hadOldChats,
	inTabs = false,
	onContinue,
	onPolicy,
}: {
	hadOldChats: boolean;
	/** In Connect's place, not over the whole app. */
	inTabs?: boolean;
	onContinue: () => void;
	onPolicy: () => void;
}) {
	const insets = useSafeAreaInsets();
	const player = useMiniPlayerInset();
	const { intro } = COPY;
	const bottom = inTabs
		? (ENDS_AT_TABS ? 0 : insets.bottom) + player
		: insets.bottom;
	return (
		<View className="flex-1 bg-background" style={{ paddingTop: insets.top }}>
			<ScrollView
				className="flex-1"
				contentContainerClassName="gap-8 px-8 pb-8"
				contentContainerStyle={{ paddingTop: TOP }}
			>
				<AppText accessibilityRole="header" center variant="display">
					{intro.title}
				</AppText>
				<Point {...intro.new} icon={ICONS.new} />
				{hadOldChats ? <Point {...intro.earlier} icon={ICONS.earlier} /> : null}
				<Point {...intro.encryption} icon={ICONS.encryption} />
				<Point {...intro.policy} icon={ICONS.policy} onLink={onPolicy} />
			</ScrollView>
			<View className="px-6 pt-3" style={{ paddingBottom: bottom + BOTTOM }}>
				<GlassButton
					className="min-h-13 items-center justify-center px-6 py-2"
					fill="accent"
					onPress={onContinue}
					testID="chat-intro-continue"
				>
					<AppText color="accentForeground" variant="body" weight="semibold">
						{intro.continue}
					</AppText>
				</GlassButton>
			</View>
		</View>
	);
}

function Point({
	body,
	icon,
	link,
	onLink,
	title,
}: {
	body: string;
	icon: IconName;
	link?: string;
	onLink?: () => void;
	title: string;
}) {
	const accent = useTokenColor("accent");
	return (
		<View className="flex-row gap-4">
			<View className="w-9 items-center pt-1">
				<Icon color={accent} name={icon} size={28} />
			</View>
			<View className="flex-1 gap-1">
				<View accessible className="gap-1">
					<AppText variant="subhead" weight="semibold">
						{title}
					</AppText>
					<AppText color="muted" variant="detail">
						{body}
					</AppText>
				</View>
				{link ? (
					<PressScale
						accessibilityRole="link"
						className="self-start py-1"
						hitSlop={10}
						onPress={onLink}
					>
						<AppText color="accentInk" variant="detail" weight="semibold">
							{link}
						</AppText>
					</PressScale>
				) : null}
			</View>
		</View>
	);
}
