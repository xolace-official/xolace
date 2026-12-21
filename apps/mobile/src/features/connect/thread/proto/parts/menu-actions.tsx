// PROTOTYPE (throwaway, #1271). The menu's rows and reaction strip, shared by every
// menu shape; offline greys what needs the server and says so.
import { setStringAsync } from "expo-clipboard";
import { Pressable, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { cn } from "@/lib/cn";
import { playSoftPress } from "@/lib/haptics";
import { REACTIONS, useProto } from "../proto-context";
import { type MenuItem, menuFor, type ProtoMessage } from "../proto-model";

export function useMenu(m: ProtoMessage, close: () => void) {
	const { thread } = useProto();
	const { actions, state } = thread;
	const menu = menuFor(m, Date.now());
	const run = (item: MenuItem) => {
		if (item.needsConnection && state.offline) {
			return;
		}
		close();
		const go: Record<MenuItem["action"], () => void> = {
			copy: () => setStringAsync(m.text),
			delete: () => actions.remove(m),
			edit: () => actions.startEdit(m),
			editBlocked: () => actions.editBlocked(m),
			pickBackUp: () => actions.setComposer("open"),
			reply: () => actions.setReplyTo(m),
			report: () => actions.setReporting(m),
		};
		go[item.action]();
	};
	const react = (emoji: string) => {
		playSoftPress();
		actions.react(m.id, emoji);
		close();
	};
	return { menu, offline: state.offline, react, run };
}

export function ReactionStrip({
	m,
	onReact,
	disabled,
}: {
	m: ProtoMessage;
	onReact: (e: string) => void;
	disabled: boolean;
}) {
	return (
		<View className={cn("flex-row gap-1", disabled && "opacity-40")}>
			{REACTIONS.map((e) => {
				const on = m.reactions?.some((r) => r.mine && r.emoji === e);
				return (
					<Pressable
						className={cn(
							"h-10 w-10 items-center justify-center rounded-full",
							on && "bg-accent/25"
						)}
						disabled={disabled}
						key={e}
						onPress={() => onReact(e)}
					>
						<AppText className="text-[24px] leading-[30px]" variant="body">
							{e}
						</AppText>
					</Pressable>
				);
			})}
		</View>
	);
}

export function MenuRow({
	item,
	offline,
	onPress,
	last,
}: {
	item: MenuItem;
	offline: boolean;
	onPress: () => void;
	last: boolean;
}) {
	const off = item.needsConnection && offline;
	return (
		<Pressable
			className={cn(
				"px-4 py-3 active:bg-surface-secondary",
				!last && "border-separator border-b",
				off && "opacity-45"
			)}
			onPress={onPress}
		>
			<AppText color={item.danger ? "dangerInk" : "foreground"} variant="body">
				{item.label}
			</AppText>
			{off ? (
				<AppText className="text-[12px]" color="muted" variant="caption">
					Needs a connection
				</AppText>
			) : null}
		</Pressable>
	);
}
