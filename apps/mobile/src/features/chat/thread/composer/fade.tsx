import { View } from "react-native";
import { LinearGradient } from "@/components/shared/styled";
import { clearOf } from "@/design/clear-of";
import { useTokenColor } from "@/lib/use-token-color";

/** Between the top of the composer and what is in it (`pt-3`). */
const PADDING = 12;
const FADE = { above: 24, below: 60, locations: [0, 0.45, 1] as const };

/** Most of it comes in the padding, where no message rests: the last one's ticks stay readable. */
const UNDER_TEXT = FADE.above + PADDING;

/**
 * The timeline fades out under what sits at the bottom of the thread. `underText` when words stand
 * on it with nothing of their own behind them: it is all page by then, or messages show through.
 */
export function Fade({ underText = false }: { underText?: boolean }) {
	const page = useTokenColor("background");
	if (underText) {
		return (
			<View
				className="absolute right-0 left-0"
				pointerEvents="none"
				style={{ bottom: -FADE.below, top: -FADE.above }}
			>
				<LinearGradient
					colors={[clearOf(page), clearOf(page, 0.2), page]}
					locations={[0, FADE.above / UNDER_TEXT, 1]}
					style={{ height: UNDER_TEXT }}
				/>
				<View className="flex-1 bg-background" />
			</View>
		);
	}
	return (
		<LinearGradient
			className="absolute right-0 left-0"
			colors={[clearOf(page), clearOf(page, 0.8), page]}
			locations={FADE.locations}
			pointerEvents="none"
			style={{ bottom: -FADE.below, top: -FADE.above }}
		/>
	);
}
