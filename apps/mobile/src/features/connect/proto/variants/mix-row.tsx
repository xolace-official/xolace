// PROTOTYPE (throwaway, #1275). D's chat row: Signal's row (accent time and count pill when
// unread, "You:" previews, ticks, grey count when muted) on WhatsApp's hairline, which starts at
// the text column, with a faint accent wash while unread (Bluesky). Swipe right for read or
// unread; left for mute and archive, and a long pull left archives. Long press peeks.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { ChatPeek } from "../parts/chat-peek";
import { openChat } from "../parts/list-shell";
import { MutedGlyph, PreviewLine, ProtoAvatar, Ticks } from "../parts/row-bits";
import { RowMenu } from "../parts/row-menu";
import { type SwipeAction, SwipeRow } from "../parts/swipe-row";
import { type ProtoChat, statusWord, whenOf } from "../proto-model";
import { actions } from "../use-proto-connect";
import { Lined } from "./mix-top";

function swipes(chat: ProtoChat): {
	leading: SwipeAction[];
	trailing: SwipeAction[];
} {
	if (chat.status === "incoming") {
		return { leading: [], trailing: [] };
	}
	const unread = chat.unread > 0;
	const quiet = chat.muted !== null;
	return {
		leading: [
			{
				icon: unread ? "message" : "message.badge",
				key: "read",
				label: unread ? "Read" : "Unread",
				onPress: () => actions.markRead(chat.id, unread),
				tone: "accent",
			},
		],
		trailing: [
			{
				icon: quiet ? "bell" : "bell.slash",
				key: "mute",
				label: quiet ? "Unmute" : "Mute",
				onPress: () => actions.mute(chat.id, quiet ? null : "on"),
				tone: "quiet",
			},
			{
				icon: chat.archived ? "tray.and.arrow.up" : "archivebox",
				key: "archive",
				label: chat.archived ? "Unarchive" : "Archive",
				onPress: () => actions.archive(chat.id, !chat.archived),
				tone: "ember",
			},
		],
	};
}

export function MixRow({ chat }: { chat: ProtoChat }) {
	const quiet = chat.muted !== null;
	const unread = chat.unread > 0;
	const request = chat.status === "incoming";
	const hot = unread && !quiet;
	const word = statusWord(chat);
	return (
		<SwipeRow full {...swipes(chat)}>
			<RowMenu
				chat={chat}
				onPress={() => openChat(chat)}
				preview={<ChatPeek chat={chat} />}
			>
				<View className="flex-row items-center gap-3 bg-background pl-4">
					{hot ? (
						<View
							className="absolute inset-0 bg-accent-wash/60"
							pointerEvents="none"
						/>
					) : null}
					<ProtoAvatar chat={chat} dim={chat.status === "ended"} />
					<Lined>
						<View className="flex-row items-center gap-1.5">
							<AppText
								className="shrink"
								numberOfLines={1}
								variant="subhead"
								weight="semibold"
							>
								{chat.name}
							</AppText>
							{word ? (
								<AppText color="muted" variant="caption">
									· {word}
								</AppText>
							) : null}
							{quiet ? <MutedGlyph /> : null}
							<View className="flex-1" />
							<AppText
								color={hot || request ? "accentInk" : "muted"}
								variant="caption"
								weight={hot ? "semibold" : undefined}
							>
								{whenOf(chat.at, Date.now())}
							</AppText>
						</View>
						<View className="flex-row items-center gap-2">
							<View className="flex-1">
								{request ? (
									<AppText color="accentInk" variant="detail" weight="medium">
										Wants to talk · {chat.request?.origin}
									</AppText>
								) : (
									<PreviewLine bold={hot} chat={chat} you />
								)}
							</View>
							<Ticks chat={chat} />
							{unread || request ? (
								<View
									className={cn(
										"min-w-5 items-center rounded-full px-1.5 py-px",
										quiet ? "bg-muted/50" : "bg-accent"
									)}
								>
									<AppText
										color="accentForeground"
										variant="caption"
										weight="semibold"
									>
										{request ? "1" : chat.unread}
									</AppText>
								</View>
							) : null}
						</View>
					</Lined>
				</View>
			</RowMenu>
		</SwipeRow>
	);
}
