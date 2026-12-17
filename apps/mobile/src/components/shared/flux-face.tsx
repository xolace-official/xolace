// Flux live, where a scene needs only his face: the volume flame, breathing and blinking, in
// the expression the scene asks for. Scenes that show what Flux is doing (a campfire, the
// kindling avatars) keep the illustrated `Flux` image.
import type { StyleProp, ViewStyle } from "react-native";
import { View } from "react-native";
import { NEUTRAL, type Pose, PRESETS } from "@/components/xolace-face/pose";
import { useFace } from "@/components/xolace-face/use-face";
import { XolaceFace } from "@/components/xolace-face/xolace-face";

const FACES = {
	/** Glancing off to the side, at the message being written. */
	aside: { ...NEUTRAL, gazeX: 0.7, tilt: 0.1 },
	/** Leaning in, as if to ask quietly. */
	lean: { ...NEUTRAL, gazeX: 0.35, tilt: 0.2 },
	thinking: PRESETS.thinking,
} as const satisfies Record<string, Pose>;

interface Props {
	face: keyof typeof FACES;
	height?: number;
	label?: string;
	style?: StyleProp<ViewStyle>;
	width: number;
}

export function FluxFace({ face, width, height, style, label }: Props) {
	const live = useFace(FACES[face]);
	const h = height ?? width;
	return (
		<View
			accessibilityLabel={label}
			accessibilityRole={label ? "image" : undefined}
			accessible={Boolean(label)}
			pointerEvents="none"
			style={[
				{ alignItems: "center", height: h, justifyContent: "center", width },
				style,
			]}
		>
			<XolaceFace face={live} size={Math.min(width, h)} />
		</View>
	);
}
