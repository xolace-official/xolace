// PROTOTYPE (throwaway, #1284). D3's header, after Signal-Android's ConversationTitleView:
// a flat toolbar in the page colour with a hairline, back arrow, a 40 pt avatar, name and
// status left-aligned, help and overflow on the right. Plain React Native on both platforms.
import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import { XolacerAvatar } from "../../../parts/xolacer-avatar";
import { COUNTERPART } from "../proto-fixtures";
import { BACK, back, HELP, noop } from "./header-shared";

export const DROID_BAR_H = 60;

function IconButton({
	children,
	label,
	onPress,
}: {
	children: React.ReactNode;
	label: string;
	onPress: () => void;
}) {
	return (
		<Pressable
			accessibilityLabel={label}
			android_ripple={{ borderless: true, radius: 22 }}
			className="h-12 w-12 items-center justify-center rounded-full active:bg-foreground/10"
			onPress={onPress}
		>
			{children}
		</Pressable>
	);
}

export function DroidBar({ sub }: { sub: string }) {
	const fg = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	return (
		<View className="h-[60px] flex-row items-center px-1">
			<IconButton label="Back" onPress={back}>
				<Icon color={fg} name={BACK} size={22} />
			</IconButton>
			<Pressable
				accessibilityLabel={`${COUNTERPART.name}'s profile`}
				className="flex-1 flex-row items-center gap-3"
				onPress={noop}
			>
				<XolacerAvatar id={COUNTERPART.id} name={COUNTERPART.name} size={40} />
				<View className="shrink">
					<AppText
						className="text-[17px]"
						numberOfLines={1}
						variant="subhead"
						weight="semibold"
					>
						{COUNTERPART.name}
					</AppText>
					<AppText
						className="text-[13px]"
						color="muted"
						numberOfLines={1}
						variant="caption"
					>
						{sub}
					</AppText>
				</View>
			</Pressable>
			<IconButton label="Get help" onPress={noop}>
				<Icon color={danger} name={HELP} size={22} />
			</IconButton>
			<IconButton label="More" onPress={noop}>
				<Icon
					color={fg}
					name={{ android: "more_vert", ios: "ellipsis" }}
					size={22}
				/>
			</IconButton>
		</View>
	);
}
