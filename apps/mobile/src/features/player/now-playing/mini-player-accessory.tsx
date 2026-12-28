import { Image } from "expo-image";
import { NativeTabs } from "expo-router/native-tabs";
import { useThemeColor } from "heroui-native";
import { Pressable, View } from "react-native";
import Animated from "react-native-reanimated";

import { AppText } from "@/components/shared/app-text";
import { PieceArt } from "@/components/shared/piece-art";
import { SymbolView } from "@/components/shared/symbol-view";
import { PLAYER_COPY } from "@/features/player/copy";
import {
	MarqueeTitle,
	useAttentionPulse,
} from "@/features/player/now-playing/mini-player-motion";
import {
	type MiniArt,
	type MiniPlayer,
	useMiniPlayer,
} from "@/features/player/now-playing/use-mini-player";
import { useAccessibilityInfo } from "@/helpers/hooks/use-accessability-info";
import { cn } from "@/lib/cn";
import { imageSource } from "@/lib/image-source";
import { coverColors } from "@/lib/piece-cover";

// Object form: a bare SF name renders nothing on Android.
const PLAY = {
	android: "play_arrow",
	ios: "play.fill",
	web: "play_arrow",
} as const;
const PAUSE = { android: "pause", ios: "pause.fill", web: "pause" } as const;
const CLOSE = { android: "close", ios: "xmark", web: "close" } as const;
const MOON = { android: "bedtime", ios: "moon.fill", web: "bedtime" } as const;

const ART = {
	borderCurve: "continuous",
	borderRadius: 5,
	height: 32,
	width: 32,
} as const;

export function MiniPlayerAccessory() {
	const placement = NativeTabs.BottomAccessory.usePlacement();
	const player = useMiniPlayer();
	return <MiniPlayerContent inline={placement === "inline"} player={player} />;
}

export function MiniPlayerContent({
	inline,
	player,
}: {
	inline: boolean;
	player: MiniPlayer | null;
}) {
	const [foreground, muted] = useThemeColor(["foreground", "muted"]);
	const { reduceTransparencyEnabled } = useAccessibilityInfo();
	const pulse = useAttentionPulse();
	if (!player) {
		return null;
	}
	const {
		state: { title, kicker, art, isPlaying, sleeping },
		actions: { open, toggle, dismiss },
	} = player;

	const playGlyph = (
		<Pressable
			accessibilityLabel={isPlaying ? PLAYER_COPY.pause : PLAYER_COPY.play}
			accessibilityRole="button"
			className="p-1.5"
			hitSlop={8}
			onPress={toggle}
		>
			<SymbolView
				name={isPlaying ? PAUSE : PLAY}
				size={inline ? 16 : 20}
				tintColor={foreground}
			/>
		</Pressable>
	);

	return (
		<Animated.View
			className={cn(
				"flex-1 flex-row items-center py-2",
				inline ? "gap-2 pr-6 pl-4" : "gap-2.5 pr-3.5 pl-[15px]",
				reduceTransparencyEnabled && "rounded-full bg-surface"
			)}
			style={pulse}
		>
			<Pressable
				accessibilityHint={PLAYER_COPY.mini.openHint}
				accessibilityLabel={
					(inline ? title : `${title}, ${kicker}`) +
					(sleeping ? PLAYER_COPY.mini.sleeping : "")
				}
				accessibilityRole="button"
				className="flex-1 flex-row items-center gap-2.5"
				onPress={open}
			>
				<MiniArtwork art={art} />
				<View className="min-w-0 flex-1">
					<MarqueeTitle
						className={cn(
							"font-semibold text-foreground",
							inline ? "text-[13px]" : "text-[15px]"
						)}
						title={title}
					/>
					{!inline && (
						<View className="flex-row items-center gap-1">
							{sleeping ? (
								<SymbolView name={MOON} size={12} tintColor={muted} />
							) : null}
							<AppText
								className="flex-1 text-[13px] text-muted"
								numberOfLines={1}
							>
								{kicker}
							</AppText>
						</View>
					)}
				</View>
			</Pressable>
			{playGlyph}
			{!inline && (
				<Pressable
					accessibilityHint={PLAYER_COPY.mini.closeHint}
					accessibilityLabel={PLAYER_COPY.mini.close}
					accessibilityRole="button"
					className="p-1.5"
					hitSlop={8}
					onPress={dismiss}
				>
					<SymbolView
						name={CLOSE}
						size={16}
						tintColor={muted}
						weight="semibold"
					/>
				</Pressable>
			)}
		</Animated.View>
	);
}

function MiniArtwork({ art }: { art: MiniArt }) {
	if ("pieceId" in art) {
		return (
			<PieceArt
				colors={coverColors(art.pieceId)}
				radius={ART.borderRadius}
				size={ART.width}
			/>
		);
	}
	return <Image source={imageSource(art.thumbUrl)} style={ART} />;
}
