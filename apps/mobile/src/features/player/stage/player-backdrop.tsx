import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { View } from "react-native";
import { imageSource } from "@/lib/image-source";
import { PLAYER_SCRIM } from "../player-palette";

const ABSOLUTE_FILL = { inset: 0, position: "absolute" } as const;
const BLUR = 40;

/** How much a piece's tint shows through the scrim (#1006). */
const TINT_OPACITY = 0.55;

export function PlayerBackdrop({
	coverUrl,
	tint,
}: {
	coverUrl?: string;
	tint?: readonly [string, string];
}) {
	return (
		<View className="absolute inset-0 bg-player-scrim" pointerEvents="none">
			{coverUrl ? (
				<Image
					blurRadius={BLUR}
					contentFit="cover"
					source={imageSource(coverUrl)}
					style={ABSOLUTE_FILL}
				/>
			) : null}
			{!coverUrl && tint ? (
				<LinearGradient
					colors={tint}
					end={{ x: 1, y: 1 }}
					start={{ x: 0, y: 0 }}
					style={[ABSOLUTE_FILL, { opacity: TINT_OPACITY }]}
				/>
			) : null}
			<LinearGradient
				colors={PLAYER_SCRIM.colors}
				locations={PLAYER_SCRIM.locations}
				style={ABSOLUTE_FILL}
			/>
		</View>
	);
}
