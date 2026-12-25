import { LinearGradient } from "@/components/shared/styled";
import { clearOf } from "@/design/clear-of";
import { useTokenColor } from "@/lib/use-token-color";

const FADE = { above: 24, below: 60, locations: [0, 0.45, 1] as const };

/** The timeline fades out under what sits at the bottom of the thread. */
export function Fade() {
	const page = useTokenColor("background");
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
