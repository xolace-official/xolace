import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { PressScale } from "@/components/shared/press-scale";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { PersonAvatar } from "../person-avatar";
import { LEAD, Lined } from "./lined";
import { type ChatRow, spokenRow } from "./list-model";
import { PreviewLine } from "./preview-line";

const BELL_OFF = {
	android: "notifications_off",
	ios: "bell.slash.fill",
} as const;

export function ChatRowView({
	connecting,
	onPress,
	row,
}: {
	/** Xolace can't be reached. */
	connecting: boolean;
	onPress: () => void;
	row: ChatRow;
}) {
	const muted = useTokenColor("muted");
	/** Unread, and they want to hear of it. */
	const hot = row.unread !== undefined && !row.muted;
	return (
		<PressScale
			accessibilityLabel={spokenRow(row, connecting)}
			card
			className="flex-row items-center gap-3 bg-background pl-4"
			onPress={onPress}
			testID="chat-row"
		>
			{hot ? (
				<View
					className="absolute inset-0 bg-accent-wash/60"
					pointerEvents="none"
				/>
			) : null}
			<View className={cn(row.ended && "opacity-60")}>
				<PersonAvatar name={row.name} photoUrl={row.avatarUrl} size={LEAD} />
			</View>
			<Lined>
				<View className="flex-row items-center gap-1.5">
					<AppText
						className="shrink"
						numberOfLines={1}
						variant="subhead"
						weight="semibold"
					>
						{row.name}
					</AppText>
					{row.status ? (
						<AppText color="muted" variant="caption">
							· {row.status}
						</AppText>
					) : null}
					{row.muted ? <Icon color={muted} name={BELL_OFF} size={12} /> : null}
					<View className="flex-1" />
					<AppText
						color={hot ? "accentInk" : "muted"}
						variant="caption"
						weight={hot ? "semibold" : undefined}
					>
						{row.time}
					</AppText>
				</View>
				<View className="flex-row items-center gap-2">
					<PreviewLine bold={hot} preview={row.preview} />
					{row.unread ? (
						<Count count={row.unread.count} quiet={row.muted} />
					) : null}
				</View>
			</Lined>
		</PressScale>
	);
}

/** With no count, a dot. */
function Count({ count, quiet }: { count?: string; quiet: boolean }) {
	const fill = quiet ? "bg-muted" : "bg-accent";
	if (!count) {
		return <View className={cn("size-2.5 rounded-full", fill)} />;
	}
	return (
		<View
			className={cn("min-w-5 items-center rounded-full px-1.5 py-px", fill)}
		>
			<AppText
				className={quiet ? "text-background" : undefined}
				color={quiet ? undefined : "accentForeground"}
				variant="caption"
				weight="semibold"
			>
				{count}
			</AppText>
		</View>
	);
}
