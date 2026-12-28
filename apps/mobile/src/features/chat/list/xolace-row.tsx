import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { VERIFIED, XolaceMark } from "@/components/shared/xolace-mark";
import { useTokenColor } from "@/lib/use-token-color";
import { COPY } from "../copy";
import { LEAD, Lined } from "../lined";
import { useChatListScreen } from "./chat-list-data";
import { type XolaceRow as Row, spokenXolace } from "./list-model";
import { XolaceMenu } from "./row-menu";

/**
 * What Xolace tells everyone, pinned over the chats. It isn't swiped, since nothing a swipe does to
 * a chat can be done to it. Held, it can be marked read, while something in it is unread.
 */
export function XolaceRow({ row }: { row: Row }) {
	const { actions, state } = useChatListScreen();
	const label = spokenXolace(row);
	const onPress = () => actions.open(row.id);
	return row.unread ? (
		<XolaceMenu
			connected={state.connected}
			label={label}
			onAct={(act) => actions.act(row, act)}
			onPress={onPress}
		>
			<Look row={row} />
		</XolaceMenu>
	) : (
		<PressScale
			accessibilityLabel={label}
			card
			onPress={onPress}
			testID="xolace-row"
		>
			<Look row={row} />
		</PressScale>
	);
}

function Look({ row: { text, time, title, unread } }: { row: Row }) {
	const accent = useTokenColor("accent");
	const color = unread ? "foreground" : "muted";
	return (
		<View className="flex-row items-center gap-3 bg-background pl-4">
			{unread ? (
				<View
					className="absolute inset-0 bg-accent-wash/60"
					pointerEvents="none"
				/>
			) : null}
			<XolaceMark size={LEAD} />
			<Lined>
				<View className="flex-row items-center gap-1.5">
					<AppText
						className="shrink"
						numberOfLines={1}
						variant="subhead"
						weight="semibold"
					>
						{COPY.announcements.name}
					</AppText>
					<Icon color={accent} name={VERIFIED} size={14} />
					<View className="flex-1" />
					<AppText
						color={unread ? "accentInk" : "muted"}
						variant="caption"
						weight={unread ? "semibold" : undefined}
					>
						{time}
					</AppText>
				</View>
				<View className="flex-row items-center gap-2">
					<View className="min-w-0 flex-1">
						{title ? (
							<AppText
								color={color}
								numberOfLines={1}
								variant="detail"
								weight="medium"
							>
								{title}
							</AppText>
						) : null}
						<AppText
							color={color}
							numberOfLines={title ? 1 : 2}
							variant="detail"
						>
							{text}
						</AppText>
					</View>
					{unread ? <View className="size-2.5 rounded-full bg-accent" /> : null}
				</View>
			</Lined>
		</View>
	);
}
