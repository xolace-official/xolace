import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { MUTED_ICON } from "../acts/acts";
import { LEAD, Lined } from "../lined";
import { PersonAvatar } from "../person-avatar";
import type { ChatRow } from "./list-model";
import { PreviewLine } from "./preview-line";

/** How a chat looks in a list. `ChatItem` adds what it does. */
export function ChatRowView({ row }: { row: ChatRow }) {
	const muted = useTokenColor("muted");
	/** Unread, and they want to hear of it. */
	const hot = row.unread !== undefined && !row.muted;
	return (
		<View className="flex-row items-center gap-3 bg-background pl-4">
			{hot ? (
				<View
					className="absolute inset-0 bg-accent-wash/60"
					pointerEvents="none"
				/>
			) : null}
			<View className={cn(row.ended && "opacity-60")}>
				<PersonAvatar
					deleted={row.deleted}
					name={row.name}
					photoUrl={row.avatarUrl}
					size={LEAD}
				/>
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
					{row.muted ? (
						<Icon color={muted} name={MUTED_ICON} size={12} />
					) : null}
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
		</View>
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
