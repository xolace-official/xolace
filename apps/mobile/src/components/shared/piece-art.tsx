import { ActivityIndicator } from "react-native";
import { Icon } from "@/components/shared/icon";
import { LinearGradient } from "@/components/shared/styled";
import { useTokenColor } from "@/lib/use-token-color";

/** The music note, as a share of the cover's side. */
const NOTE = 0.32;
const START = { x: 0, y: 0 };
const END = { x: 1, y: 1 };

/**
 * A piece's default cover art (#997, #1006): its two-stop wash (`coverColors`
 * in `src/lib/piece-cover.ts`) with a music note, or a spinner while it is
 * being made. The pieces' cards and the player draw it at their own sizes.
 */
export function PieceArt({
	colors,
	making = false,
	radius,
	size,
}: {
	colors: readonly [string, string];
	making?: boolean;
	radius: number;
	size: number;
}) {
	const ink = useTokenColor("piece-cover-ink");
	return (
		<LinearGradient
			className="items-center justify-center border-continuous"
			colors={colors}
			end={END}
			start={START}
			style={{ borderRadius: radius, height: size, width: size }}
		>
			{making ? (
				<ActivityIndicator color={ink} />
			) : (
				<Icon
					color={ink}
					name={{ android: "music_note", ios: "music.note" }}
					size={size * NOTE}
				/>
			)}
		</LinearGradient>
	);
}
