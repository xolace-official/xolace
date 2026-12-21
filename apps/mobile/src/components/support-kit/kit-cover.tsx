import { Icon } from "@/components/shared/icon";
import { LinearGradient } from "@/components/shared/styled";
import { coverTokens } from "@/components/support-kit/support-kit-model";
import { useTokenColor, useTokenColors } from "@/lib/use-token-color";

/** A kit's cover from the fixed set; an unknown key draws the default. */
/** A cover's corner radius, as a share of its side; the pile's cards match it. */
export const COVER_RADIUS = 0.24;
const GLYPH = 0.38;

export function KitCover({
	coverKey,
	size,
}: {
	coverKey: string;
	size: number;
}) {
	const [from, to] = useTokenColors(coverTokens(coverKey));
	const ink = useTokenColor("foreground");
	return (
		<LinearGradient
			className="items-center justify-center border-continuous"
			colors={[from, to]}
			end={{ x: 1, y: 1 }}
			start={{ x: 0, y: 0 }}
			style={{ borderRadius: size * COVER_RADIUS, height: size, width: size }}
		>
			<Icon
				color={ink}
				name={{ android: "stacks", ios: "square.stack.3d.up" }}
				size={size * GLYPH}
			/>
		</LinearGradient>
	);
}
