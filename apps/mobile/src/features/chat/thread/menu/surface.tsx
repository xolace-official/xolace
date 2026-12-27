import { GlassView, isLiquidGlassAvailable } from "expo-glass-effect";
import { StyleSheet, View } from "react-native";
import { ZoomIn, ZoomOut } from "react-native-reanimated";
import { shortFade } from "@/design/entering";
import { useScheme } from "@/design/scheme";
import { PLAY_AS_CHOSEN } from "@/design/springs";
import { cn } from "@/lib/cn";
import { SolidPill } from "../solid-pill";

const GLASS = isLiquidGlassAvailable();
const { reduceMotion } = PLAY_AS_CHOSEN;
const ZOOM_OUT = ZoomOut.duration(140).reduceMotion(reduceMotion);
// iOS draws no glass in a view that is fading.
const LESS = GLASS ? undefined : shortFade();

/** How a piece of the menu comes and goes. `bounce`: 1 is none. */
export const comes = (bounce: number) => {
	const zoom = ZoomIn.springify()
		.dampingRatio(bounce)
		.reduceMotion(reduceMotion);
	return (reduced: boolean) => ({
		entering: reduced ? LESS : zoom,
		exiting: reduced ? undefined : ZOOM_OUT,
	});
};

/** Of the panel and the grid: `rounded-card`. */
export const PANEL_RADIUS = 24;

/** Behind a piece of the menu, not around it: glass would clip an emoji that swells. */
export function Surface({ radius }: { radius: number }) {
	const scheme = useScheme();
	return GLASS ? (
		<GlassView
			colorScheme={scheme}
			glassEffectStyle="regular"
			style={[
				StyleSheet.absoluteFill,
				{ borderCurve: "continuous", borderRadius: radius },
			]}
		/>
	) : (
		<View className="absolute inset-0">
			<SolidPill
				className={cn(
					"flex-1",
					radius === PANEL_RADIUS ? "rounded-card" : "rounded-full"
				)}
			/>
		</View>
	);
}
