import { useTokenColor, useTokenColors } from "@/lib/use-token-color";
import { Icon } from "./icon";
import { LinearGradient } from "./styled";

const FLAME = { android: "local_fire_department", ios: "flame.fill" } as const;
const GLOW = ["connect-flame-1", "connect-flame-2", "connect-flame-3"];
const START = { x: 0.3, y: 0.2 };
const END = { x: 0.9, y: 1 };
const GLYPH = 0.42;

/** Beside the name, where it is really Xolace that speaks. */
export const VERIFIED = {
	android: "verified",
	ios: "checkmark.seal.fill",
} as const;

/** Xolace's own face, among the people someone hears from. The name beside it speaks for it. */
export function XolaceMark({ size = 48 }: { size?: number }) {
	const [from = "", through = "", to = ""] = useTokenColors(GLOW);
	const onArt = useTokenColor("on-art");
	return (
		<LinearGradient
			accessibilityElementsHidden
			className="items-center justify-center rounded-full"
			colors={[from, through, to]}
			end={END}
			importantForAccessibility="no-hide-descendants"
			start={START}
			style={{ height: size, width: size }}
		>
			<Icon color={onArt} name={FLAME} size={size * GLYPH} />
		</LinearGradient>
	);
}
