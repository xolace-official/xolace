import { View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { COPY } from "../copy";
import { PersonAvatar } from "../person-avatar";
import type { ChatRow } from "./list-model";
import { KindIcon } from "./preview-line";

const WIDTH = 300;
const FACE = 40;
const LINES = 6;

/**
 * What a long press lifts above the row's menu: who it is, and the last thing said, on its side
 * of the thread. Only a picture of what the row knows. The thread isn't opened, so nothing counts
 * as read and nobody hears of it.
 */
export function ChatPeek({ row }: { row: ChatRow }) {
	const { name, said, status, time, unread } = row;
	const yours = said.by === "you";
	return (
		<View className="gap-3 bg-background p-4" style={{ width: WIDTH }}>
			<View className="flex-row items-center gap-3">
				<PersonAvatar
					deleted={row.deleted}
					name={name}
					photoUrl={row.avatarUrl}
					size={FACE}
				/>
				<View className="flex-1">
					<AppText numberOfLines={1} variant="subhead" weight="semibold">
						{name}
					</AppText>
					<AppText color="muted" variant="caption">
						{status ?? time}
					</AppText>
				</View>
			</View>
			<View className="h-px bg-separator" />
			{said.by ? (
				<View
					className={cn(
						"max-w-[85%] rounded-[18px] px-3.5 py-2",
						yours ? "self-end bg-accent" : "self-start bg-surface-secondary",
						said.fate === "notSent" && "opacity-70"
					)}
				>
					<AppText
						color={yours ? "accentForeground" : undefined}
						numberOfLines={LINES}
						variant="callout"
					>
						{said.text}
					</AppText>
				</View>
			) : (
				<AppText center color="muted" italic variant="detail">
					{said.text}
				</AppText>
			)}
			{said.fate ? (
				<View className="-mt-1 flex-row items-center gap-1 self-end">
					<KindIcon kind={said.fate} />
					{said.fate === "notSent" ? (
						<AppText color="dangerInk" variant="caption" weight="semibold">
							{COPY.notSent.label}
						</AppText>
					) : null}
				</View>
			) : null}
			{unread?.count && unread.count !== "1" ? (
				<AppText center color="muted" variant="caption">
					{COPY.newMessages(unread.count)}
				</AppText>
			) : null}
		</View>
	);
}
