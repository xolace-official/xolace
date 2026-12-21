// PROTOTYPE (throwaway, #1271, #1284). D's long-press pieces without glass: D1 ("flat")
// on any device, and D's own fallback on Android and iOS < 26. The same strip, panel
// and emoji grid as glass-menu.ios.tsx, as solid surfaces with a hairline and a shadow,
// in the geometry use-slide-pick.ts splits (glass-menu-shared.ts).
import { Pressable, ScrollView, View } from "react-native";
import Animated, {
	useAnimatedStyle,
	withSpring,
} from "react-native-reanimated";
import { AppText } from "@/components/shared/app-text";
import { Icon } from "@/components/shared/icon";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { REACTIONS } from "../proto-context";
import type { MenuItem } from "../proto-model";
import {
	ACTION_ICON,
	dividerBefore,
	type GridProps,
	MORE_EMOJI,
	type PanelProps,
	STRIP_PILL_H,
	type StripProps,
} from "./glass-menu-shared";

const SURFACE = "border border-foreground/10 bg-surface shadow-card";

/** Messages' swell under the sliding finger, on the UI thread. */
export function Swell({
	lit,
	scale = 1.45,
	lift = 0,
	children,
}: {
	lit: boolean;
	scale?: number;
	lift?: number;
	children: React.ReactNode;
}) {
	const style = useAnimatedStyle(() => ({
		transform: [
			{ translateY: withSpring(lit ? -lift : 0, { dampingRatio: 0.6 }) },
			{ scale: withSpring(lit ? scale : 1, { dampingRatio: 0.6 }) },
		],
	}));
	return <Animated.View style={style}>{children}</Animated.View>;
}

export function GlassStrip({
	m,
	onReact,
	onMore,
	disabled,
	hover,
}: StripProps) {
	const fg = useTokenColor("foreground");
	return (
		<View className={cn("flex-row gap-2", disabled && "opacity-45")}>
			<View
				className={cn("flex-row items-center rounded-full px-1.5", SURFACE)}
				style={{ height: STRIP_PILL_H }}
			>
				{REACTIONS.map((e, i) => {
					const on = m.reactions?.some((r) => r.mine && r.emoji === e);
					return (
						<Pressable
							className={cn(
								"h-11 w-11 items-center justify-center rounded-full",
								on && "bg-accent/25"
							)}
							disabled={disabled}
							key={e}
							onPress={() => onReact(e)}
						>
							<Swell lit={hover === i}>
								<AppText className="text-[26px] leading-[32px]" variant="body">
									{e}
								</AppText>
							</Swell>
						</Pressable>
					);
				})}
			</View>
			<Swell lit={hover === REACTIONS.length} scale={1.2}>
				<Pressable
					accessibilityLabel="More reactions"
					className={cn("items-center justify-center rounded-full", SURFACE)}
					disabled={disabled}
					onPress={onMore}
					style={{ height: STRIP_PILL_H, width: STRIP_PILL_H }}
				>
					<Icon
						color={fg}
						name={{ android: "add_reaction", ios: "face.smiling" }}
						size={21}
					/>
				</Pressable>
			</Swell>
		</View>
	);
}

export function ActionRow({
	item,
	lit,
	off,
	onPress,
	rounded = true,
}: {
	item: MenuItem;
	lit: boolean;
	off: boolean;
	onPress: () => void;
	rounded?: boolean;
}) {
	const fg = useTokenColor("foreground");
	const danger = useTokenColor("danger-ink");
	const color = item.danger ? danger : fg;
	return (
		<Pressable
			className={cn(
				"mx-1.5 flex-row items-center gap-3.5 px-[18px] py-[11px] active:bg-foreground/10",
				rounded && "rounded-[14px]",
				lit && "bg-foreground/10",
				off && "opacity-45"
			)}
			onPress={onPress}
		>
			<Icon color={color} name={ACTION_ICON[item.action]} size={18} />
			<View className="flex-1">
				<AppText
					color={item.danger ? "dangerInk" : "foreground"}
					variant="body"
				>
					{item.label}
				</AppText>
				{off ? (
					<AppText className="text-[12px]" color="muted" variant="caption">
						Needs a connection
					</AppText>
				) : null}
			</View>
		</Pressable>
	);
}

export function GlassActions({ items, offline, onRun, hover }: PanelProps) {
	return (
		<View className={cn("w-[250px] rounded-[24px] py-1.5", SURFACE)}>
			{items.map((it, i) => (
				<View key={it.action}>
					{dividerBefore(items, i) ? (
						<View className="mx-4 my-1.5 h-px bg-separator" />
					) : null}
					<ActionRow
						item={it}
						lit={hover === i}
						off={Boolean(it.needsConnection && offline)}
						onPress={() => onRun(it)}
					/>
				</View>
			))}
		</View>
	);
}

export function GlassEmojiGrid({ onPick }: GridProps) {
	return (
		<ScrollView className={cn("h-[230px] w-[300px] rounded-[24px]", SURFACE)}>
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
