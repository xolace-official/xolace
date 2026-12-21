// PROTOTYPE (throwaway, #1284). D3, after Signal-Android's long-press
// (ConversationReactionOverlay + ConversationContextMenu): the thread dims under a scrim
// (no blur), the bubble stays put, a reaction bar sits above it and an elevated card of
// icon rows below. An emoji under the sliding finger rises and swells, as Signal's does.
// "+" opens a bottom sheet of every emoji (Signal's ReactWithAnyEmojiBottomSheet), which
// native Android (D2) shares. Plain React Native, the same on both platforms.
import { Pressable, ScrollView, View } from "react-native";
import Animated, {
	FadeIn,
	FadeOut,
	SlideInDown,
	SlideOutDown,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { REACTIONS } from "../proto-context";
import { ActionRow, Swell } from "./glass-menu-rn";
import {
	dividerBefore,
	type GridProps,
	MORE_EMOJI,
	type PanelProps,
	STRIP_PILL_H,
	type StripProps,
} from "./glass-menu-shared";

/** Signal's cards: no hairline, a deeper Material shadow. */
const CARD = "bg-surface shadow-card";

export function DroidStrip({
	m,
	onReact,
	onMore,
	disabled,
	hover,
}: StripProps) {
	const fg = useTokenColor("foreground");
	return (
		<View
			className={cn(
				"flex-row items-center gap-2 rounded-[28px] pl-1.5",
				CARD,
				disabled && "opacity-45"
			)}
			style={{ elevation: 8, height: STRIP_PILL_H }}
		>
			<View className="flex-row">
				{REACTIONS.map((e, i) => {
					const on = m.reactions?.some((r) => r.mine && r.emoji === e);
					return (
						<Pressable
							className="h-11 w-11 items-center justify-center"
							disabled={disabled}
							key={e}
							onPress={() => onReact(e)}
						>
							<Swell lift={14} lit={hover === i} scale={1.5}>
								<AppText className="text-[26px] leading-[32px]" variant="body">
									{e}
								</AppText>
							</Swell>
							{on ? (
								<View className="absolute bottom-0.5 h-1 w-1 rounded-full bg-accent" />
							) : null}
						</Pressable>
					);
				})}
			</View>
			<Pressable
				accessibilityLabel="More reactions"
				className={cn(
					"items-center justify-center rounded-full",
					hover === REACTIONS.length && "bg-foreground/10"
				)}
				disabled={disabled}
				onPress={onMore}
				style={{ height: STRIP_PILL_H, width: STRIP_PILL_H }}
			>
				<Icon
					color={fg}
					name={{ android: "add_reaction", ios: "face.smiling" }}
					size={22}
				/>
			</Pressable>
		</View>
	);
}

export function DroidActions({ items, offline, onRun, hover }: PanelProps) {
	return (
		<View
			className={cn("w-[250px] rounded-[18px] py-1.5", CARD)}
			style={{ elevation: 8 }}
		>
			{items.map((it, i) => (
				<View key={it.action}>
					{dividerBefore(items, i) ? (
						<View className="my-1.5 h-px bg-separator" />
					) : null}
					<ActionRow
						item={it}
						lit={hover === i}
						off={Boolean(it.needsConnection && offline)}
						onPress={() => onRun(it)}
						rounded={false}
					/>
				</View>
			))}
		</View>
	);
}

/** Signal's "React with any emoji" sheet. Shared by D2 on Android and D3. */
export function EmojiSheet({
	onPick,
	onClose,
}: GridProps & { onClose: () => void }) {
	const insets = useSafeAreaInsets();
	return (
		<View className="absolute inset-0 z-20">
			<Animated.View
				className="absolute inset-0 bg-black/30"
				entering={FadeIn.duration(150)}
				exiting={FadeOut.duration(150)}
			>
				<Pressable className="flex-1" onPress={onClose} />
			</Animated.View>
			<Animated.View
				className="absolute right-0 bottom-0 left-0 rounded-t-[28px] bg-surface pt-2.5"
				entering={SlideInDown.duration(260)}
				exiting={SlideOutDown.duration(200)}
				style={{ paddingBottom: insets.bottom + 8 }}
			>
				<View className="mb-3 h-1 w-8 self-center rounded-full bg-foreground/25" />
				<AppText className="mx-5 mb-2" variant="subhead" weight="semibold">
					React with any emoji
				</AppText>
				<ScrollView className="max-h-[300px]">
					<View className="flex-row flex-wrap px-3">
						{MORE_EMOJI.map((e) => (
							<Pressable
								className="h-12 w-[12.5%] items-center justify-center"
								key={e}
								onPress={() => onPick(e)}
							>
								<AppText className="text-[28px] leading-[34px]" variant="body">
									{e}
								</AppText>
							</Pressable>
						))}
					</View>
				</ScrollView>
			</Animated.View>
		</View>
	);
}
