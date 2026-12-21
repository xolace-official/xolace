// PROTOTYPE (throwaway, #1271). D's long-press pieces without SwiftUI glass (Android,
// iOS < 26): the same strip, panel and emoji grid as plain surfaces.
import { Pressable, ScrollView, View } from "react-native";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { useTokenColor } from "@/lib/use-token-color";
import {
	type GridProps,
	MORE_EMOJI,
	type PanelProps,
	type StripProps,
} from "./glass-menu-shared";
import { MenuRow, ReactionStrip } from "./menu-actions";

export function GlassStrip({ m, onReact, onMore, disabled }: StripProps) {
	const fg = useTokenColor("foreground");
	return (
		<View className="flex-row items-center gap-2">
			<View className="rounded-full bg-surface px-1.5 py-1 shadow-card">
				<ReactionStrip disabled={disabled} m={m} onReact={onReact} />
			</View>
			<Pressable
				accessibilityLabel="More reactions"
				className="h-11 w-11 items-center justify-center rounded-full bg-surface shadow-card"
				disabled={disabled}
				onPress={onMore}
			>
				<Icon
					color={fg}
					name={{ android: "add_reaction", ios: "face.smiling" }}
					size={20}
				/>
			</Pressable>
		</View>
	);
}

export function GlassActions({ items, offline, onRun }: PanelProps) {
	return (
		<View className="w-[250px] overflow-hidden rounded-[20px] bg-surface shadow-card">
			{items.map((it, i) => (
				<MenuRow
					item={it}
					key={it.action}
					last={i === items.length - 1}
					offline={offline}
					onPress={() => onRun(it)}
				/>
			))}
		</View>
	);
}

export function GlassEmojiGrid({ onPick }: GridProps) {
	return (
		<ScrollView className="h-[230px] w-[300px] rounded-[20px] bg-surface shadow-card">
			<View className="flex-row flex-wrap p-2.5">
				{MORE_EMOJI.map((e) => (
					<Pressable
						className="h-10 w-10 items-center justify-center"
						key={e}
						onPress={() => onPick(e)}
					>
						<AppText className="text-[26px] leading-[32px]" variant="body">
							{e}
						</AppText>
					</Pressable>
				))}
			</View>
		</ScrollView>
	);
}
