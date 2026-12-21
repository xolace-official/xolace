// PROTOTYPE (throwaway, #1271). One floating glass piece, as the sample apps draw it:
// t3code's GlassSurface (hairline border + a 0 6 28 shadow on a wrapper, so the glass
// reads on a light page) and Bluesky's composer (the glass tinted a step off the page).
// Untinted regular glass vanishes on our light themes: what the first cut got wrong.
import {
	isLiquidGlassAvailable,
	GlassView as RawGlassView,
} from "expo-glass-effect";
import type { ReactNode } from "react";
import { Pressable, View, type ViewStyle } from "react-native";
import { withUniwind } from "uniwind";
import { useScheme } from "@/design/scheme";
import { cn } from "@/lib/cn";
import { useTokenColor } from "@/lib/use-token-color";
import { useProto } from "../proto-context";
import { fallbackOf } from "../use-proto-thread";

export const HAS_GLASS = isLiquidGlassAvailable();
const GlassView = withUniwind(RawGlassView);

export function Glass({
	children,
	className,
	radius = 22,
	onPress,
	label,
	flex,
}: {
	children?: ReactNode;
	className?: string;
	radius?: number;
	onPress?: () => void;
	label?: string;
	flex?: boolean;
}) {
	const scheme = useScheme();
	// #1284's takes draw no glass on any device.
	const { variant } = useProto();
	const glass = HAS_GLASS && fallbackOf(variant) === null;
	const dark = scheme === "dark";
	const surface = useTokenColor("surface-secondary");
	const shape: ViewStyle = { borderCurve: "continuous", borderRadius: radius };
	// The shadow sits on a wrapper: glass clips, and a clipped view can't cast one.
	const shadow: ViewStyle = {
		...shape,
		shadowColor: "black",
		shadowOffset: { height: 6, width: 0 },
		shadowOpacity: dark ? 0.35 : 0.12,
		shadowRadius: 18,
	};
	const body = glass ? (
		<GlassView
			className={cn("border border-foreground/10", className)}
			colorScheme={scheme}
			glassEffectStyle="regular"
			isInteractive={Boolean(onPress)}
			style={[shape, { overflow: "hidden" }]}
			tintColor={`${surface}${dark ? "66" : "8C"}`}
		>
			{children}
		</GlassView>
	) : (
		<View
			className={cn("border border-foreground/10 bg-surface", className)}
			style={shape}
		>
			{children}
		</View>
	);
	const wrapped = (
		<View className={flex ? "flex-1" : undefined} style={shadow}>
			{body}
		</View>
	);
	if (!onPress) {
		return wrapped;
	}
	return (
		<Pressable
			accessibilityLabel={label}
			accessibilityRole="button"
			className={flex ? "flex-1" : undefined}
			hitSlop={6}
			onPress={onPress}
		>
			{wrapped}
		</Pressable>
	);
}
