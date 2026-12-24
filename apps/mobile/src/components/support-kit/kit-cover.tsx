import { View } from "react-native";
import { Icon } from "@/components/shared/icon";
import { LinearGradient } from "@/components/shared/styled";
import { coverTokens } from "@/components/support-kit/support-kit-model";
import { clearOf } from "@/design/clear-of";
import { useScheme } from "@/design/scheme";
import { useTokenColors } from "@/lib/use-token-color";

/** A cover's corner radius, as a share of its side; the pile's cards match it. */
export const COVER_RADIUS = 0.24;
const GLYPH = 0.38;
/** The glyph's frosted disc on a lit cover, as a share of the cover's side. */
const DISC = 0.56;
const SHEEN_END = { x: 0.7, y: 0.75 };
const CORNER = { x: 0, y: 0 };
/** How strong the light on a lit cover is. Dark themes take far less: a full sheen turns the colour grey. */
const LIGHT = {
	dark: { disc: 0.16, edge: 0.22, rim: 0.3, sheen: 0.16 },
	light: { disc: 0.34, edge: 0.45, rim: 0.7, sheen: 0.5 },
} as const;
const FAR_CORNER = { x: 1, y: 1 };

/**
 * A kit's cover from the fixed set; an unknown key draws the default. `lit`,
 * for a cover shown large: light falls across it from the top left, its edge
 * catches it, and the glyph sits on a frosted disc.
 */
export function KitCover({
	coverKey,
	lit = false,
	size,
}: {
	coverKey: string;
	lit?: boolean;
	size: number;
}) {
	const [from, to] = useTokenColors(coverTokens(coverKey));
	const [ink, light] = useTokenColors(["foreground", "on-art"]);
	const lightOf = LIGHT[useScheme() === "dark" ? "dark" : "light"];
	const radius = size * COVER_RADIUS;
	const glyph = (
		<Icon
			color={ink}
			name={{ android: "stacks", ios: "square.stack.3d.up" }}
			size={size * GLYPH}
		/>
	);
	return (
		<LinearGradient
			className="items-center justify-center overflow-hidden border-continuous"
			colors={[from, to]}
			end={FAR_CORNER}
			start={CORNER}
			style={{ borderRadius: radius, height: size, width: size }}
		>
			{lit ? (
				<>
					<LinearGradient
						className="absolute inset-0"
						colors={[clearOf(light, lightOf.sheen), clearOf(light, 0)]}
						end={SHEEN_END}
						pointerEvents="none"
						start={CORNER}
					/>
					<View
						className="items-center justify-center rounded-full"
						style={{
							backgroundColor: clearOf(light, lightOf.disc),
							boxShadow: `0px 6px 16px -6px ${clearOf(ink, 0.3)}, inset 0px 1px 0px ${clearOf(light, lightOf.rim)}`,
							height: size * DISC,
							width: size * DISC,
						}}
					>
						{glyph}
					</View>
					<View
						className="absolute inset-0 border-continuous"
						pointerEvents="none"
						style={{
							borderColor: clearOf(light, lightOf.edge),
							borderRadius: radius,
							borderWidth: 1,
						}}
					/>
				</>
			) : (
				glyph
			)}
		</LinearGradient>
	);
}
