// PROTOTYPE (throwaway, #1275). What a long press lifts above the row's menu (rakazo and Signal's
// peek): who it is, then the last thing said, as a bubble on its side of the thread. Reading it
// here doesn't mark the chat read.
import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { type ProtoChat, previewOf, statusWord, whenOf } from "../proto-model";
import { ProtoAvatar } from "./row-bits";

export const PEEK_WIDTH = 300;

function mineOf(c: ProtoChat): boolean {
	return "mine" in c.last ? c.last.mine : false;
}

export function ChatPeek({ chat }: { chat: ProtoChat }) {
	const word = statusWord(chat);
	const { text } = previewOf(chat, { you: false });
	const mine = mineOf(chat);
	const said = chat.last.kind === "text" || chat.last.kind === "emoji";
	return (
		<View className="gap-3 bg-background p-4" style={{ width: PEEK_WIDTH }}>
			<View className="flex-row items-center gap-3">
				<ProtoAvatar chat={chat} size={40} />
				<View className="flex-1">
					<AppText numberOfLines={1} variant="subhead" weight="semibold">
						{chat.name}
					</AppText>
					<AppText color="muted" variant="caption">
						{word ?? whenOf(chat.at, Date.now())}
					</AppText>
				</View>
			</View>
			<View className="h-px bg-separator" />
			{said ? (
				<View
					className={cn(
						"max-w-[85%] rounded-[18px] px-3.5 py-2",
						mine ? "self-end bg-accent" : "self-start bg-surface-secondary"
					)}
				>
					<AppText
						color={mine ? "accentForeground" : undefined}
						numberOfLines={6}
						variant="callout"
					>
						{text}
					</AppText>
				</View>
			) : (
				<AppText center color="muted" italic variant="detail">
					{text}
				</AppText>
			)}
			{chat.unread > 1 ? (
				<AppText center color="muted" variant="caption">
					{chat.unread} new messages
				</AppText>
			) : null}
		</View>
	);
}
