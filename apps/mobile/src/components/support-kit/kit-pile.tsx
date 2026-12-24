import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
	useAnimatedStyle,
	useSharedValue,
} from "react-native-reanimated";
import { COVER_RADIUS, KitCover } from "@/components/support-kit/kit-cover";
import { coverTokens } from "@/components/support-kit/support-kit-model";
import { clearOf } from "@/design/clear-of";
import { spring } from "@/design/springs";
import { useEffectiveReducedMotion } from "@/lib/motion/use-effective-reduced-motion";
import { useTokenColor, useTokenColors } from "@/lib/use-token-color";

/** Where the two cards behind the cover rest: degrees, and shifts as a share of the cover's side. */
const BACKS = [
	{ rotate: -10, tint: 0.4, x: -0.13, y: 0.02 },
	{ rotate: 8, tint: 0.7, x: 0.13, y: -0.01 },
] as const;
/** Room around the cover for the tilted corners and the shadow, as a share of its side. */
const ROOM = 0.18;

/** Which way the pile leans: stable per cover, so the same kit always stacks the same way. */
function leanOf(coverKey: string): 1 | -1 {
	let sum = 0;
	for (const ch of coverKey) {
		sum += ch.charCodeAt(0);
	}
	return sum % 2 === 0 ? 1 : -1;
}

/** One card behind the cover: the cover's own colour, lighter the further back, fanned out from under it. */
function BackCard({
	back,
	lean,
	open,
	size,
	tint,
}: {
	back: (typeof BACKS)[number];
	lean: 1 | -1;
	open: { get: () => number };
	size: number;
	tint: string;
}) {
	const ink = useTokenColor("foreground");
	const fanned = useAnimatedStyle(() => {
		const p = open.get();
		return {
			transform: [
				{ translateX: back.x * size * lean * p },
				{ translateY: back.y * size * p },
				{ rotate: `${back.rotate * lean * p}deg` },
			],
		};
	});
	const radius = size * COVER_RADIUS;
	return (
		<Animated.View
			style={[
				{
					borderCurve: "continuous",
					borderRadius: radius,
					boxShadow: `0px 8px 18px -6px ${clearOf(ink, 0.22)}`,
					height: size,
					position: "absolute",
					width: size,
				},
				fanned,
			]}
		>
			<View
				className="flex-1 overflow-hidden bg-surface"
				style={{ borderCurve: "continuous", borderRadius: radius }}
			>
				<View
					className="flex-1 border border-on-art/60"
					style={{
						backgroundColor: clearOf(tint, back.tint),
						borderCurve: "continuous",
						borderRadius: radius,
					}}
				/>
			</View>
		</Animated.View>
	);
}

/**
 * A kit's cover drawn as a small stack of cards fanned out behind it: "a few
 * things inside". The cards are the cover's colour, so they read on any page,
 * and they fan out once as the pile appears.
 */
export function KitPile({
	coverKey,
	size,
}: {
	coverKey: string;
	size: number;
}) {
	const [, deep] = useTokenColors(coverTokens(coverKey));
	const ink = useTokenColor("foreground");
	const reduced = useEffectiveReducedMotion();
	const open = useSharedValue(reduced ? 1 : 0);
	// biome-ignore lint/plugin/no-unreasoned-effect: fans the back cards out (a Reanimated shared value) once, on mount.
	useEffect(() => {
		open.set(spring("bloom", 1, reduced));
	}, [open, reduced]);
	const lean = leanOf(coverKey);
	const room = size * ROOM;
	return (
		<View
			className="items-center justify-center"
			style={{ height: size + room * 2, width: size + room * 2 }}
		>
			{BACKS.map((back) => (
				<BackCard
					back={back}
					key={back.rotate}
					lean={lean}
					open={open}
					size={size}
					tint={deep}
				/>
			))}
			<View
				style={{
					borderCurve: "continuous",
					borderRadius: size * COVER_RADIUS,
					boxShadow: `0px 1px 2px ${clearOf(ink, 0.18)}, 0px 16px 30px -8px ${clearOf(deep, 0.6)}`,
					transform: [{ rotate: `${-2 * lean}deg` }],
				}}
			>
				<KitCover coverKey={coverKey} lit size={size} />
			</View>
		</View>
	);
}
